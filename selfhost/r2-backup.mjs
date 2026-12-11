import { createHash, createHmac } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { root } from './storage.mjs';

const encodeRfc3986 = str => encodeURIComponent(str).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const sha256Hex = data => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const decodeXml = s => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'" }[m]));

async function runPool(items, concurrency, fn) {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) await fn(items[index++]);
  });
  await Promise.all(workers);
}

export function createR2Client({ endpoint, bucket, accessKeyId, secretAccessKey, fetchImpl = fetch }) {
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are required.');
  }
  const base = endpoint.replace(/\/+$/, '');

  async function request(method, key = '', { query = {}, body = null, contentType } = {}) {
    const pathParts = key ? [bucket, ...key.split('/').filter(Boolean)] : [bucket];
    const encodedPath = '/' + pathParts.map(encodeRfc3986).join('/');
    const url = new URL(base + encodedPath);
    const entries = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(String(v))])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const canonicalQuery = entries.map(([k, v]) => `${k}=${v}`).join('&');
    if (canonicalQuery) url.search = '?' + canonicalQuery;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payload = body === null ? '' : body;
    const payloadHash = sha256Hex(payload);
    const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [method, encodedPath, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
    const kSigning = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, dateStamp), 'auto'), 's3'), 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const headers = {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    };
    if (contentType) headers['Content-Type'] = contentType;

    const response = await fetchImpl(url, { method, headers, body: body === null ? undefined : body });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
      throw new Error(`R2 ${method} ${key || '/'} failed (${response.status}${code ? ': ' + code : ''})`);
    }
    return response;
  }

  return {
    async list(prefix = '') {
      const keys = [];
      let continuationToken = '';
      for (;;) {
        const res = await request('GET', '', {
          query: { 'list-type': '2', prefix, ...(continuationToken ? { 'continuation-token': continuationToken } : {}) }
        });
        const xml = await res.text();
        for (const block of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const k = /<Key>([\s\S]*?)<\/Key>/.exec(block[1])?.[1];
          if (k) keys.push(decodeXml(k));
        }
        const truncated = /<IsTruncated>true<\/IsTruncated>/i.test(xml);
        const nextToken = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
        if (!truncated || !nextToken) break;
        continuationToken = decodeXml(nextToken);
      }
      return keys;
    },
    async put(key, buffer, contentType = 'application/octet-stream') {
      await request('PUT', key, { body: buffer, contentType });
    },
    async get(key) {
      const res = await request('GET', key);
      return Buffer.from(await res.arrayBuffer());
    },
    async del(key) {
      await request('DELETE', key);
    }
  };
}

export async function backupToR2({ dataDir, client, retention = 30 }) {
  const dir = resolve(dataDir);
  const sqliteFile = join(dir, 'studio.sqlite');
  if (!existsSync(sqliteFile)) throw new Error('Database not found: ' + sqliteFile);

  const tmp = mkdtempSync(join(tmpdir(), 'papercraft-r2-backup-'));
  try {
    const snapPath = join(tmp, 'studio.sqlite');
    const db = new DatabaseSync(sqliteFile);
    try {
      db.exec('PRAGMA busy_timeout=5000;');
      db.exec(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
    } finally {
      db.close();
    }

    const snapDb = new DatabaseSync(snapPath, { readOnly: true });
    let counts;
    try {
      counts = {
        drafts: snapDb.prepare('SELECT count(*) AS n FROM drafts').get().n,
        versions: snapDb.prepare('SELECT count(*) AS n FROM versions').get().n,
        narration: snapDb.prepare('SELECT count(*) AS n FROM narration').get().n
      };
    } finally {
      snapDb.close();
    }

    const rawSqlite = readFileSync(snapPath);
    const gz = gzipSync(rawSqlite);
    const sqliteSha256 = sha256Hex(gz);
    const timestamp = new Date().toISOString();
    const stamp = timestamp.replace(/[:.]/g, '-');
    const sqliteKey = `snapshots/studio-${stamp}.sqlite.gz`;

    await client.put(sqliteKey, gz, 'application/gzip');

    const audioDir = join(dir, 'audio');
    const localAudio = existsSync(audioDir) ? readdirSync(audioDir).filter(f => /^[0-9a-f]{64}\.mp3$/.test(f)).sort() : [];
    const existingAudio = new Set(await client.list('audio/'));
    const missingAudio = localAudio.filter(f => !existingAudio.has('audio/' + f));

    await runPool(missingAudio, 4, async file => {
      await client.put('audio/' + file, readFileSync(join(audioDir, file)), 'audio/mpeg');
    });

    const manifest = {
      version: 1,
      timestamp,
      sqliteKey,
      sqliteSha256,
      sqliteBytes: rawSqlite.length,
      sqliteGzipBytes: gz.length,
      audioCount: localAudio.length,
      uploadedAudioCount: missingAudio.length,
      counts
    };
    await client.put('latest.json', Buffer.from(JSON.stringify(manifest, null, 2)), 'application/json');

    const keep = Math.max(1, Number(retention) || 30);
    const allSnapshots = (await client.list('snapshots/')).filter(k => k.endsWith('.sqlite.gz')).sort().reverse();
    const pruned = allSnapshots.slice(keep);
    await runPool(pruned, 4, key => client.del(key));

    return {
      snapshotKey: sqliteKey,
      sqliteBytes: rawSqlite.length,
      sqliteGzipBytes: gz.length,
      sqliteSha256,
      audioTotal: localAudio.length,
      audioUploaded: missingAudio.length,
      audioSkipped: localAudio.length - missingAudio.length,
      prunedSnapshots: pruned.length,
      counts
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export async function restoreFromR2({ targetDir, client }) {
  const dest = resolve(targetDir);
  if (existsSync(dest)) throw new Error('Target directory must not exist: ' + dest);

  const manifest = JSON.parse((await client.get('latest.json')).toString('utf8'));
  const gz = await client.get(manifest.sqliteKey);
  if (sha256Hex(gz) !== manifest.sqliteSha256) throw new Error('Snapshot SHA-256 mismatch.');
  const rawSqlite = gunzipSync(gz);

  mkdirSync(dest, { recursive: true, mode: 0o700 });
  try {
    const sqliteDest = join(dest, 'studio.sqlite');
    const audioDest = join(dest, 'audio');
    writeFileSync(sqliteDest, rawSqlite, { mode: 0o600 });
    mkdirSync(audioDest, { recursive: true, mode: 0o700 });

    const db = new DatabaseSync(sqliteDest, { readOnly: true });
    let hashes;
    let counts;
    try {
      hashes = db.prepare('SELECT hash FROM narration').all().map(r => r.hash);
      counts = {
        drafts: db.prepare('SELECT count(*) AS n FROM drafts').get().n,
        versions: db.prepare('SELECT count(*) AS n FROM versions').get().n,
        narration: hashes.length
      };
    } finally {
      db.close();
    }

    await runPool(hashes, 4, async hash => {
      const bytes = await client.get(`audio/${hash}.mp3`);
      writeFileSync(join(audioDest, `${hash}.mp3`), bytes, { mode: 0o600 });
    });

    return { targetDir: dest, sqliteKey: manifest.sqliteKey, sqliteBytes: rawSqlite.length, audioCount: hashes.length, counts };
  } catch (error) {
    rmSync(dest, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, arg] = process.argv.slice(2);
  const client = createR2Client({
    endpoint: process.env.R2_ENDPOINT,
    bucket: process.env.R2_BUCKET,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
  });
  if (command === 'restore') {
    if (!arg) throw new Error('Usage: node selfhost/r2-backup.mjs restore <targetDir>');
    console.log(JSON.stringify(await restoreFromR2({ targetDir: arg, client })));
  } else if (!command || command === 'backup') {
    const dataDir = process.env.STUDIO_DATA_DIR || resolve(root, 'data');
    const retention = Number(process.env.R2_RETENTION_COUNT || 30);
    console.log(JSON.stringify(await backupToR2({ dataDir, client, retention })));
  } else {
    throw new Error('Unknown command. Use: backup | restore <targetDir>');
  }
}
