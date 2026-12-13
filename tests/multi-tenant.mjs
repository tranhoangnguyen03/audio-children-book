import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { openStore, root } from '../selfhost/storage.mjs';
import { exportLocal, importArchive } from '../selfhost/archive.mjs';
import { story } from '../samples/lantern.mjs';
import { passages } from '../dist/selfhost/story.mjs';

const temp = mkdtempSync(join(tmpdir(), 'papercraft-mt-'));
const data = join(temp, 'data');
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(r => probe.close(r));

const origin = `http://127.0.0.1:${port}`;
const password = 'fixture-admin-password-16';
const workerKey = 'fixture-worker-key-24-chars';
const env = {
  ...process.env,
  STUDIO_DATA_DIR: data,
  STUDIO_PASSWORD: password,
  STUDIO_WORKER_KEY: workerKey,
  STUDIO_ORIGIN: origin,
  STUDIO_SITE_URL: origin,
  STUDIO_SITE_TOKEN: '',
  PORT: String(port),
  HOST: '127.0.0.1',
  STUDIO_API_BASE: 'https://fixture.invalid/v1',
  STUDIO_API_KEY: 'fixture-only',
  STUDIO_MODEL: 'fixture-model',
  ELEVENLABS_API_KEY: '',
  ELEVENLABS_API_KEY_2: '',
  FIXTURE_CALLS: join(temp, 'calls')
};

let server, worker, logs = '';
const launch = args => {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', b => { logs += b; });
  child.stderr.on('data', b => { logs += b; });
  return child;
};
const stop = async child => {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
};
const waitFor = async fn => {
  for (let i = 0; i < 150; i++) {
    const out = await fn();
    if (out) return out;
    await pause(100);
  }
  throw Error('Timed out\n' + logs);
};
async function login(identifier, pw, headers = {}) {
  return fetch(origin + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({ identifier, password: pw, next: '/' })
  });
}
async function req(path, { method = 'GET', cookie, body, headers = {} } = {}) {
  const r = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

try {
  server = launch(['--import', './tests/selfhost-provider.mjs', 'selfhost/server.mjs']);
  await waitFor(async () => {
    try { return (await fetch(origin + '/login')).ok; } catch { return false; }
  });

  // 1. Founder aliases (nguyen, giang, bamemeo), 30-day session cookie, logout invalidation
  for (const alias of ['nguyen', 'giang', 'bamemeo']) {
    const res = await login(alias, password);
    assert.equal(res.status, 303, `Alias ${alias} login failed`);
    const setCookie = res.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('Max-Age=2592000'));
    const cookie = setCookie.split(';')[0];
    const me = await req('/api/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.id, 'admin');
    assert.equal(me.json.role, 'admin');
    const out = await req('/logout', { method: 'POST', cookie, headers: { Accept: 'application/json' } });
    assert.equal(out.status, 200);
    assert.equal((await req('/api/me', { cookie })).status, 401);
  }

  // 2. Failed login rate limit (10 attempts allowed, 11th -> 429)
  for (let i = 0; i < 10; i++) {
    const fail = await login('nguyen', 'wrong-pw-' + i, { 'X-Forwarded-For': '203.0.113.9' });
    assert.equal(fail.status, 401);
  }
  assert.equal((await login('nguyen', 'wrong-pw-10', { 'X-Forwarded-For': '203.0.113.9' })).status, 429);

  // Admin logs back in cleanly from normal IP + sanitized backslash/dot-segment redirect checks
  const adminLoginRes = await fetch(origin + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ identifier: 'nguyen', password, next: '/\\evil.example' })
  });
  assert.equal(adminLoginRes.status, 303);
  assert.equal(adminLoginRes.headers.get('location'), '/');
  const dotLoginRes = await fetch(origin + '/login', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ identifier: 'nguyen', password, next: '/foo/..//evil.example' })
  });
  assert.equal(dotLoginRes.status, 303);
  assert.equal(dotLoginRes.headers.get('location'), '/');
  const adminCookie = adminLoginRes.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/me', { cookie: adminCookie, headers: { Authorization: 'Bearer ' } })).status, 401);
  assert.equal((await req('/api/me', { cookie: adminCookie, headers: { Authorization: '' } })).status, 401);

  // 3. Invite creation & signup (reject invalid code, reserved alias, duplicate email/user, and exhausted invite)
  const badSignup = await fetch(origin + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ invite: 'NOPE', username: 'alice', email: 'alice@example.com', password: 'alice-password-123' })
  });
  assert.equal(badSignup.status, 400);

  const invite = (await req('/api/admin/invites', { method: 'POST', cookie: adminCookie, body: { maxUses: 1, note: 'For Alice' } })).json;
  assert.ok(invite.code);

  const reservedAlias = await fetch(origin + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ invite: invite.code, username: 'nguyen', email: '', password: 'alice-password-123' })
  });
  assert.equal(reservedAlias.status, 409);

  const aliceSignup = await fetch(origin + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ invite: invite.code, username: 'alice', email: 'alice@example.com', password: 'alice-password-123' })
  });
  assert.equal(aliceSignup.status, 303);
  const aliceCookie = aliceSignup.headers.get('set-cookie').split(';')[0];

  const secondSignup = await fetch(origin + '/signup', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ invite: invite.code, username: 'bob', email: '', password: 'bob-password-123' })
  });
  assert.equal(secondSignup.status, 400);

  assert.equal((await req('/api/admin/overview', { cookie: aliceCookie })).status, 403);

  // 4. Tenant isolation & share links
  const adminDraft = (await req('/api/drafts', {
    method: 'POST',
    cookie: adminCookie,
    body: { kind: 'traditional', title: 'Founder Private Book', idea: 'Private family story.' }
  })).json;
  const adminV1 = (await req('/mcp', {
    method: 'POST',
    cookie: adminCookie,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'save_story_version', arguments: { draftId: adminDraft.id, briefRevision: 1, baseVersionId: null, story, notes: 'v1' } } }
  }));
  const adminVid = JSON.parse(adminV1.json.result.content[0].text).versionId;

  const sampleMp3 = readFileSync(join(root, 'public/stories/little-red/audio/en-0-0.mp3'));
  const adminParts = await passages(story);
  const otherHash = '0'.repeat(64);
  const store = openStore(data);
  for (const p of adminParts) {
    await store.BUCKET.put('audio/' + p.hash + '.mp3', sampleMp3);
    store.sqlite.prepare('INSERT OR IGNORE INTO narration VALUES (?,?)').run(p.hash, new Date().toISOString());
  }
  await store.BUCKET.put('audio/' + otherHash + '.mp3', Buffer.from('other-book-audio'));
  store.sqlite.prepare('INSERT OR IGNORE INTO narration VALUES (?,?)').run(otherHash, new Date().toISOString());
  store.close();

  const checks = { plot: true, translation: true, visuals: true, interaction: true, narration: true };
  assert.equal((await req(`/api/drafts/${adminDraft.id}/review`, { method: 'POST', cookie: adminCookie, body: { versionId: adminVid, checks }, headers: { 'X-Parent-Review': 'complete-review' } })).status, 200);
  assert.equal((await req(`/api/drafts/${adminDraft.id}/approve`, { method: 'POST', cookie: adminCookie, body: { versionId: adminVid }, headers: { 'X-Parent-Review': 'approve-version' } })).status, 200);

  // Alice cannot see or mutate founder's books via REST or MCP
  assert.deepEqual((await req('/api/drafts', { cookie: aliceCookie })).json, []);
  assert.deepEqual((await req('/api/catalog', { cookie: aliceCookie })).json.stories, []);
  assert.equal((await req(`/api/drafts/${adminDraft.id}`, { cookie: aliceCookie })).status, 404);
  assert.equal((await req(`/api/drafts/${adminDraft.id}/readiness`, { cookie: aliceCookie })).status, 404);
  assert.equal((await req(`/api/versions/${adminVid}`, { cookie: aliceCookie })).status, 404);
  assert.equal((await req(`/api/stories/${adminDraft.id}`, { cookie: aliceCookie })).status, 404);
  assert.equal((await req(`/api/audio/${adminParts[0].hash}.mp3`, { cookie: aliceCookie })).status, 404);
  assert.equal((await req(`/api/audio/${adminParts[0].hash}.mp3`, { cookie: adminCookie })).status, 200);
  assert.equal((await fetch(origin + `/api/audio/${adminParts[0].hash}.mp3`, { headers: { Cookie: adminCookie, Range: 'bytes=9999999-' } })).status, 416);
  assert.equal((await fetch(origin + `/api/drafts/${adminDraft.id}/share`, { method: 'HEAD', headers: { Cookie: adminCookie } })).status, 405);
  assert.equal((await req(`/api/drafts/${adminDraft.id}/unpublish`, { method: 'POST', cookie: aliceCookie, body: { versionId: adminVid }, headers: { 'X-Parent-Review': 'unpublish-version' } })).status, 404);
  const aliceMcpList = await req('/mcp', {
    method: 'POST',
    cookie: aliceCookie,
    body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_story_drafts', arguments: {} } }
  });
  assert.deepEqual(JSON.parse(aliceMcpList.json.result.content[0].text), []);

  // Share links: unauthenticated Reader access scoped strictly to shared book + its audio hashes
  const shareRes = await req(`/api/drafts/${adminDraft.id}/share`, { method: 'POST', cookie: adminCookie, body: {} });
  assert.equal(shareRes.status, 200);
  const shareToken = shareRes.json.shareToken;
  assert.equal((await fetch(origin + '/reader.html')).status, 401);
  assert.equal((await fetch(origin + '/reader.html?share=' + shareToken)).status, 200);
  const sharedPkg = await fetch(origin + '/api/shared/' + shareToken);
  assert.equal(sharedPkg.status, 200);
  const pkgJson = await sharedPkg.json();
  assert.ok(pkgJson.audioFiles['en-0-0'].startsWith(`/api/shared/${shareToken}/audio/`));
  const sharedAudio = await fetch(origin + pkgJson.audioFiles['en-0-0']);
  assert.equal(sharedAudio.status, 200);
  assert.equal(sharedAudio.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await sharedAudio.arrayBuffer()), sampleMp3);
  const sharedRange = await fetch(origin + pkgJson.audioFiles['en-0-0'], { headers: { Range: 'bytes=2-9' } });
  assert.equal(sharedRange.status, 206);
  assert.deepEqual(Buffer.from(await sharedRange.arrayBuffer()), sampleMp3.subarray(2, 10));
  assert.equal((await fetch(origin + `/api/shared/${shareToken}/audio/${otherHash}.mp3`)).status, 404);

  assert.equal((await req(`/api/drafts/${adminDraft.id}/unshare`, { method: 'POST', cookie: adminCookie, body: {} })).status, 200);
  assert.equal((await fetch(origin + '/api/shared/' + shareToken)).status, 404);
  assert.equal((await fetch(origin + pkgJson.audioFiles['en-0-0'])).status, 404);

  // 5. Background worker usage attribution to Alice
  const aliceDraft = (await req('/api/drafts', {
    method: 'POST',
    cookie: aliceCookie,
    body: { kind: 'traditional', title: 'Alice Story', idea: 'Alice book.' }
  })).json;
  const aliceV1 = JSON.parse((await req('/mcp', {
    method: 'POST',
    cookie: aliceCookie,
    body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'save_story_version', arguments: { draftId: aliceDraft.id, briefRevision: 1, baseVersionId: null, story, notes: 'Alice v1' } } }
  })).json.result.content[0].text);

  const editReqId = 'alice-edit-usage-001';
  assert.equal((await req(`/api/drafts/${aliceDraft.id}/jobs`, {
    method: 'POST',
    cookie: aliceCookie,
    body: { requestId: editReqId, stage: 'edit', page: 0, briefRevision: 1, versionId: aliceV1.versionId, message: 'Change page 1 background to #dce4ed.' }
  })).status, 202);
  assert.equal((await req(`/api/drafts/${aliceDraft.id}/brief`, {
    method: 'PUT',
    cookie: aliceCookie,
    body: { briefRevision: 1, title: 'Race Blocked', brief: { idea: 'Blocked while job queued.' } }
  })).status, 409);
  worker = launch(['runner/worker.mjs']);
  await waitFor(async () => {
    const r = await req(`/api/jobs/${editReqId}`, { cookie: aliceCookie });
    if (r.json?.status === 'failed') throw Error(r.json.error);
    return r.json?.status === 'complete' && r.json;
  });
  await stop(worker);
  worker = null;

  const overview = (await req('/api/admin/overview', { cookie: adminCookie })).json;
  const aliceRow = overview.users.find(u => u.username === 'alice');
  const adminRow = overview.users.find(u => u.id === 'admin');
  assert.equal(aliceRow.monthUsage.llmCalls, 2);
  assert.ok(aliceRow.monthUsage.llmChars > 0);
  assert.equal(aliceRow.monthUsage.versions, 2);
  assert.equal(adminRow.monthUsage.llmCalls, 0);
  assert.equal(adminRow.monthUsage.versions, 1);

  // 6. Password reset + account disable
  const reset = (await req(`/api/admin/users/${aliceRow.id}/reset-link`, { method: 'POST', cookie: adminCookie, body: {} })).json;
  const resetPost = await fetch(origin + '/reset', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: reset.token, password: 'alice-new-password-456' })
  });
  assert.equal(resetPost.status, 303);
  assert.equal((await req('/api/me', { cookie: aliceCookie })).status, 401, 'Reset did not invalidate old session');
  const resetReuse = await fetch(origin + '/reset', {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: reset.token, password: 'another-password-789' })
  });
  assert.equal(resetReuse.status, 400);
  const newAliceRes = await login('alice@example.com', 'alice-new-password-456');
  assert.equal(newAliceRes.status, 303);
  const newAliceCookie = newAliceRes.headers.get('set-cookie').split(';')[0];

  assert.equal((await req(`/api/admin/users/${aliceRow.id}/toggle`, { method: 'POST', cookie: adminCookie, body: {} })).status, 200);
  assert.equal((await req('/api/me', { cookie: newAliceCookie })).status, 401);
  assert.equal((await login('alice', 'alice-new-password-456')).status, 401);

  // 7. Race test single-use invite + v2 archive export/import preserves Alice & usage
  const raceInv = (await req('/api/admin/invites', { method: 'POST', cookie: adminCookie, body: { maxUses: 1, note: 'race' } })).json;
  const raceResults = await Promise.all([
    fetch(origin + '/signup', { method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ invite: raceInv.code, username: 'racer1', email: '', password: 'racer-password-1' }) }),
    fetch(origin + '/signup', { method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ invite: raceInv.code, username: 'racer2', email: '', password: 'racer-password-2' }) })
  ]);
  assert.equal(raceResults.filter(r => r.status === 303).length, 1);
  assert.equal(raceResults.filter(r => r.status === 409 || r.status === 400).length, 1);

  await stop(server);
  server = null;
  const mtArchive = join(temp, 'mt-archive');
  const mtRestored = join(temp, 'mt-restored');
  exportLocal(data, mtArchive);
  importArchive(mtArchive, mtRestored);
  const rStore = openStore(mtRestored);
  const rAlice = rStore.sqlite.prepare("SELECT id FROM users WHERE username='alice'").get();
  assert.ok(rAlice);
  assert.equal(rStore.sqlite.prepare('SELECT count(*) AS n FROM drafts WHERE user_id=?').get(rAlice.id).n, 1);
  assert.ok(rStore.sqlite.prepare('SELECT count(*) AS n FROM usage_events WHERE user_id=?').get(rAlice.id).n >= 2);
  rStore.close();

  console.log('PASS: aliases (nguyen/giang/bamemeo), 30d cookies, logout, rate limit, invite signup + race protection, cross-tenant audio/draft isolation, scoped share links + ranges + revoke, worker usage attribution, one-time reset, user disable, and multi-tenant archive round-trip.');
} finally {
  await stop(worker);
  await stop(server);
  rmSync(temp, { recursive: true, force: true });
}
