import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupToR2, createR2Client, restoreFromR2 } from '../selfhost/r2-backup.mjs';
import { openStore } from '../selfhost/storage.mjs';

const escXml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const objects = new Map();
const puts = [];

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const auth = req.headers.authorization || '';
  assert.ok(auth.startsWith('AWS4-HMAC-SHA256 Credential=test-access-key/'), 'Missing SigV4 header');
  assert.ok(req.headers['x-amz-content-sha256'], 'Missing payload hash');

  const prefixMatch = url.pathname.match(/^\/test-bucket\/?(.*)$/);
  if (!prefixMatch) { res.writeHead(404).end(); return; }
  const key = decodeURIComponent(prefixMatch[1]);

  if (req.method === 'GET' && !key && url.searchParams.get('list-type') === '2') {
    const prefix = url.searchParams.get('prefix') || '';
    const allKeys = [...objects.keys()].filter(k => k.startsWith(prefix)).sort();
    const token = Number(url.searchParams.get('continuation-token') || '0');
    const pageKeys = allKeys.slice(token, token + 2);
    const hasMore = token + 2 < allKeys.length;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>${hasMore}</IsTruncated>${hasMore ? `<NextContinuationToken>${token + 2}</NextContinuationToken>` : ''}${pageKeys.map(k => `<Contents><Key>${escXml(k)}</Key></Contents>`).join('')}</ListBucketResult>`;
    res.writeHead(200, { 'Content-Type': 'application/xml' }).end(xml);
    return;
  }

  if (req.method === 'PUT' && key) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    objects.set(key, Buffer.concat(chunks));
    puts.push(key);
    res.writeHead(200).end();
    return;
  }

  if (req.method === 'GET' && key) {
    const val = objects.get(key);
    if (!val) { res.writeHead(404, { 'Content-Type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>'); return; }
    res.writeHead(200).end(val);
    return;
  }

  if (req.method === 'DELETE' && key) {
    objects.delete(key);
    res.writeHead(204).end();
    return;
  }

  res.writeHead(400).end();
});

const temp = mkdtempSync(join(tmpdir(), 'papercraft-r2-test-'));
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const client = createR2Client({
    endpoint: `http://127.0.0.1:${port}`,
    bucket: 'test-bucket',
    accessKeyId: 'test-access-key',
    secretAccessKey: 'test-secret-key'
  });

  const dataDir = join(temp, 'data');
  const store = openStore(dataDir);
  const sampleAudio1 = Buffer.from('fixture-audio-one');
  const sampleAudio2 = Buffer.from('fixture-audio-two');
  const h1 = createHash('sha256').update(sampleAudio1).digest('hex');
  const h2 = createHash('sha256').update(sampleAudio2).digest('hex');
  store.sqlite.prepare("INSERT INTO drafts (id, title, brief, created_at, updated_at) VALUES ('d1', 'Test Book', '{}', '2026-01-01', '2026-01-01')").run();
  store.sqlite.prepare("INSERT INTO narration (hash, created_at) VALUES (?, '2026-01-01'), (?, '2026-01-01')").run(h1, h2);
  store.close();
  mkdirSync(join(dataDir, 'audio'), { recursive: true });
  writeFileSync(join(dataDir, 'audio', `${h1}.mp3`), sampleAudio1);
  writeFileSync(join(dataDir, 'audio', `${h2}.mp3`), sampleAudio2);

  // First backup uploads both MP3s + snapshot + manifest.
  const first = await backupToR2({ dataDir, client, retention: 2 });
  assert.equal(first.audioTotal, 2);
  assert.equal(first.audioUploaded, 2);
  assert.equal(first.audioSkipped, 0);
  assert.equal(first.counts.drafts, 1);

  // Wait 2ms so second snapshot timestamp sorts distinctly, verify 0 audio uploaded.
  await new Promise(r => setTimeout(r, 5));
  const putsBeforeSecond = puts.length;
  const second = await backupToR2({ dataDir, client, retention: 2 });
  assert.equal(second.audioUploaded, 0, 'Existing audio files were re-uploaded');
  assert.equal(second.audioSkipped, 2);
  assert.equal(puts.length - putsBeforeSecond, 2, 'Only new snapshot and latest.json should upload');

  // Third backup prunes oldest snapshot under retention=2.
  await new Promise(r => setTimeout(r, 5));
  const third = await backupToR2({ dataDir, client, retention: 2 });
  assert.equal(third.prunedSnapshots, 1);
  assert.equal((await client.list('snapshots/')).length, 2);

  // Restore into new dir succeeds with identical DB + audio bytes.
  const restoredDir = join(temp, 'restored');
  const restored = await restoreFromR2({ targetDir: restoredDir, client });
  assert.equal(restored.audioCount, 2);
  assert.deepEqual(readFileSync(join(restoredDir, 'audio', `${h1}.mp3`)), sampleAudio1);
  assert.deepEqual(readFileSync(join(restoredDir, 'audio', `${h2}.mp3`)), sampleAudio2);
  const rDb = new DatabaseSync(join(restoredDir, 'studio.sqlite'), { readOnly: true });
  assert.equal(rDb.prepare('SELECT title FROM drafts WHERE id=?').get('d1').title, 'Test Book');
  rDb.close();

  // Existing target dir rejected.
  await assert.rejects(() => restoreFromR2({ targetDir: restoredDir, client }), /must not exist/);

  // Corrupt snapshot rejected via SHA-256 verification.
  objects.set(third.snapshotKey, Buffer.from('corrupt-gzip-bytes'));
  await assert.rejects(() => restoreFromR2({ targetDir: join(temp, 'corrupt-dest'), client }), /SHA-256 mismatch/);

  console.log('PASS: R2 SigV4 client, paginated listing, incremental audio skip, retention pruning, restore parity, and checksum/overwrite guards.');
} finally {
  server.close();
  rmSync(temp, { recursive: true, force: true });
}
