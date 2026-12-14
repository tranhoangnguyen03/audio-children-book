import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.tmp-rd-integrated.mjs');
await build({
  stdin: {
    contents: `export { handleAPI } from './server/api.ts'; export { saveVersion } from './server/store.ts';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
});

const apiMod = await import(out + '?t=' + Date.now());
fs.unlinkSync(out);

const { createScene, resolveLayerPaths } = await import('../public/paper-layers.js');
const { createSceneClock, resolveCueTiming } = await import('../public/scene-clock.js');

const storyMod = await import(path.join(root, 'dist/selfhost/story.mjs')).catch(async () => {
  await build({
    absWorkingDir: root,
    entryPoints: ['server/story.ts'],
    outdir: 'dist/selfhost',
    bundle: true,
    platform: 'node',
    format: 'esm',
    outExtension: { '.js': '.mjs' },
  });
  return import(path.join(root, 'dist/selfhost/story.mjs'));
});

function makeDb() {
  const raw = new DatabaseSync(':memory:');
  const migDir = path.join(root, 'drizzle');
  for (const f of fs.readdirSync(migDir).filter(x => x.endsWith('.sql')).sort()) {
    raw.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
  const wrap = sql => ({
    args: [],
    bind(...a) { this.args = a; return this; },
    async all() { return { results: raw.prepare(sql).all(...this.args) }; },
    async first() { return raw.prepare(sql).get(...this.args) ?? null; },
    async run() { const r = raw.prepare(sql).run(...this.args); return { meta: { changes: Number(r.changes) } }; },
  });
  return {
    prepare: wrap,
    async batch(stmts) {
      raw.exec('BEGIN');
      try {
        const res = [];
        for (const s of stmts) res.push(await s.run());
        raw.exec('COMMIT');
        return res;
      } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
}

function makeAlignment(fullText, startOffset = 0, step = 0.04) {
  const characters = [...fullText];
  const character_start_times_seconds = characters.map((_, i) => Number((startOffset + i * step).toFixed(3)));
  const character_end_times_seconds = characters.map((_, i) => Number((startOffset + (i + 1) * step).toFixed(3)));
  return { characters, character_start_times_seconds, character_end_times_seconds };
}

// 1. Unified story combining R&D 01 (assets + variants + flipX/scale), R&D 02 (parent joint chain + ease + skewY/scaleX hinge), R&D 03 (cues + sync:"speech")
const integratedStory = {
  title: { en: 'The Knocking Wolf', vi: 'Sói gõ cửa' },
  description: { en: 'Integrated R&D 01+02+03 test story.', vi: 'Truyện thử nghiệm tích hợp R&D 01+02+03.' },
  renderer: 'paper-layers',
  assets: {
    wolfBody: {
      label: 'Wolf Torso',
      parts: {
        torso: [{ d: 'M -30 -80 L 30 -80 L 36 0 L -36 0 Z', fill: '#6c7278' }],
        scarf: [{ d: 'M -22 -72 L 22 -72 L 18 -56 L -18 -56 Z', fill: '#91635d' }],
      },
      variants: {
        eager: { scarf: [{ d: 'M -24 -72 L 24 -72 L 20 -52 L -20 -52 Z', fill: '#b84a39' }] },
      },
    },
    wolfPaw: {
      label: 'Wolf Paw',
      parts: {
        paw: [{ d: 'M 0 -8 L 48 -8 L 48 8 L 0 8 Z', fill: '#575c62' }],
      },
    },
  },
  pages: [
    {
      title: { en: 'At the door', vi: 'Trước cửa nhà' },
      passages: {
        en: ['The wolf knocked on the door.', 'Inside waited Grandma.'],
        vi: ['Sói gõ cửa nhà bà.', 'Bên trong là bà đang chờ.'],
      },
      actions: { en: ['Open door'], vi: ['Mở cửa'] },
      cues: {
        knock: {
          beat: 0,
          phrase: { en: 'knocked', vi: 'gõ cửa' },
          at: { en: 0.9, vi: 0.68 },
          fallback: 0.9,
        },
      },
      art: {
        background: '#f2e4c7',
        layers: [
          {
            id: 'wolf-root',
            asset: 'wolfBody',
            variants: ['eager'],
            x: 420,
            y: 620,
            pivotX: 0,
            pivotY: -40,
            scale: 1.05,
            flipX: false,
            poseGroup: 'wolf',
            fromBeat: 0,
            toBeat: 0,
            motion: [
              { t: 0, x: 0, rotate: 0 },
              { t: 0.5, x: 14, rotate: 4, ease: 'back' },
              { t: 1.0, x: 0, rotate: 0, ease: 'spring' },
            ],
          },
          {
            id: 'wolf-arm',
            parent: 'wolf-root',
            asset: 'wolfPaw',
            x: 24,
            y: -60,
            pivotX: 0,
            pivotY: 0,
            sync: 'speech',
            cue: 'knock',
            cueAnchor: 0.25,
            fromBeat: 0,
            toBeat: 0,
            motion: [
              { t: 0, rotate: -20 },
              { t: 0.25, rotate: 12, ease: 'in' },
              { t: 0.55, rotate: -10, ease: 'spring' },
            ],
          },
          {
            id: 'door-panel',
            poseGroup: 'door',
            fromBeat: 0,
            toBeat: 0,
            pivotX: 600,
            pivotY: 500,
            paths: [{ d: 'M 520 320 L 600 320 L 600 620 L 520 620 Z', fill: '#8c6244' }],
          },
          {
            id: 'door-open',
            poseGroup: 'door',
            fromBeat: 1,
            toBeat: 1,
            pivotX: 600,
            pivotY: 500,
            paths: [{ d: 'M 520 320 L 600 320 L 600 620 L 520 620 Z', fill: '#8c6244' }],
            motion: [
              { t: 0, scaleX: 1, skewY: 0 },
              { t: 0.6, scaleX: 0.18, skewY: 10, ease: 'out' },
            ],
          },
        ],
      },
    },
  ],
};

const validated = storyMod.validateStory(integratedStory);
assert.ok(validated.assets?.wolfBody, 'validateStory preserves assets');

// Check resolved-path cap (<= 80) blocks bloated asset layers
const bloated = structuredClone(integratedStory);
bloated.assets.huge = {
  parts: {
    p1: Array.from({ length: 40 }, () => ({ d: 'M 0 0 L 1 1 Z', fill: '#000' })),
    p2: Array.from({ length: 40 }, () => ({ d: 'M 0 0 L 1 1 Z', fill: '#000' })),
    p3: [{ d: 'M 0 0 L 1 1 Z', fill: '#000' }],
  },
};
bloated.pages[0].art.layers.push({ id: 'too-many', asset: 'huge' });
assert.throws(() => storyMod.validateStory(bloated), /resolves to 81 paths/);

// 2. Render test: asset resolution + parent transform chain + speech-synced cue + Beat-1 continuous handoff
const transforms = [];
globalThis.Path2D = class FakePath2D { constructor(d) { this.d = d; } };
const makeCtx = () => ({
  save() {}, restore() {}, clearRect() {}, fillRect() {},
  createPattern() { return '#000'; },
  translate(x, y) { transforms.push(['T', x, y]); },
  rotate(a) { transforms.push(['R', a]); },
  scale(sx, sy) { transforms.push(['S', sx, sy]); },
  transform(a, b, c, d, e, f) { transforms.push(['M', a, b, c, d, e, f]); },
  fill() {}, stroke() {},
});
globalThis.document = { createElement: () => ({ width: 1000, height: 850, getContext: makeCtx }) };

const resolvedPaths = resolveLayerPaths(validated.pages[0].art.layers[0], validated.assets);
assert.equal(resolvedPaths.length, 2);
assert.equal(resolvedPaths[1].fill, '#b84a39', 'variant overrides scarf colour');

const canvas = globalThis.document.createElement('canvas');
const scene = createScene(canvas, { story: validated, inspectMotion: true });
const clock = createSceneClock({ page: 0, beat: 0, language: 'vi', readAloud: true, now: () => 1000 });
clock.setSpeechProgress({ time: 0.68, state: 'playing' });
const snap = clock.snapshot(2500);
const timing = resolveCueTiming(validated.pages[0], validated.pages[0].art.layers[1], snap, 1.5);
assert.equal(timing.drivenBy, 'speech');
assert.ok(Math.abs(timing.localSeconds - 0.25) < 0.001, 'speech cue aligns paw impact at 0.68s VI');

transforms.length = 0;
scene.render(snap);
assert.ok(transforms.some(t => t[0] === 'R'), 'parent + child transforms rendered');

// Beat 1 continuous poseGroup handoff: door-open should not squash vertically to 0.015 at t=0.01s
transforms.length = 0;
clock.triggerReveal(1, 3000);
scene.render(clock.snapshot(3010));
const scaleCalls = transforms.filter(t => t[0] === 'S');
assert.ok(scaleCalls.every(([, , sy]) => sy > 0.5), 'continuous poseGroup handoff avoids Beat-1 pancake squash');
assert.ok(transforms.some(t => t[0] === 'M'), 'hinge skewY transform applied on Beat 1');

// 3. ElevenLabs /with-timestamps auto-populates page.cues + stores .align.json
const db = makeDb();
const bucketMap = new Map();
const env = {
  DB: db,
  BUCKET: {
    async put(k, v) { bucketMap.set(k, v); },
    async get(k) {
      if (!bucketMap.has(k)) return null;
      const v = bucketMap.get(k);
      return { text: async () => (typeof v === 'string' ? v : Buffer.from(v).toString('utf8')) };
    },
  },
  ELEVENLABS_API_KEY: 'test-key',
  STUDIO_API_BASE: 'https://example.test/v1',
  STUDIO_API_KEY: 'test-key',
  STUDIO_MODEL: 'test-model',
  STUDIO_ORIGIN: 'http://local',
  STUDIO_BACKGROUND_JOBS: 'true',
  STUDIO_WORKER_KEY: 'test-worker-key-12345678901234',
  user: { id: 'admin', username: 'bamemeo', role: 'admin' },
};
const req = (p, method = 'GET', body, extraHeaders = {}) =>
  apiMod.handleAPI(new Request('http://local/api/' + p, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: 'http://local', ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  }), env).then(async r => {
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('ndjson')) {
      const lines = (await r.text()).trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
      const done = lines.find(x => x.type === 'done');
      const err = lines.find(x => x.type === 'error');
      if (err) throw new Error(err.message);
      return { status: r.status, data: done?.result };
    }
    return { status: r.status, data: await r.json() };
  });

const draftRes = await req('drafts', 'POST', { title: 'The Knocking Wolf', idea: 'Integrated test' });
assert.equal(draftRes.status, 201, JSON.stringify(draftRes));
const draft = draftRes.data;
const savedVer = await apiMod.saveVersion(env, {
  draftId: draft.id,
  briefRevision: draft.brief_revision,
  baseVersionId: null,
  story: integratedStory,
  notes: 'v1 integrated',
});

const origFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const s = String(url);
  assert.ok(s.includes('/with-timestamps?output_format=mp3_44100_128'), 'Uses ElevenLabs /with-timestamps: ' + s);
  const body = JSON.parse(options.body);
  const align = makeAlignment(body.text, 0.2, 0.05);
  return new Response(JSON.stringify({
    audio_base64: Buffer.from([1, 2, 3, 4]).toString('base64'),
    alignment: align,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

try {
  let rem = 1;
  while (rem > 0) {
    const r = await req(`drafts/${draft.id}/narrate`, 'POST', { versionId: savedVer.versionId, count: 2 });
    assert.equal(r.status, 200);
    rem = r.data.remaining;
  }
} finally {
  globalThis.fetch = origFetch;
}

const afterNarrate = (await req(`versions/${savedVer.versionId}`)).data;
const knockCue = afterNarrate.story.pages[0].cues.knock;
assert.equal(knockCue.verified.en, true, 'EN cue auto-verified from ElevenLabs alignment');
assert.equal(knockCue.verified.vi, true, 'VI cue auto-verified from ElevenLabs alignment');
assert.match(knockCue.clipHash.en, /^[0-9a-f]{64}$/);
assert.match(knockCue.clipHash.vi, /^[0-9a-f]{64}$/);
// "[warmly] The wolf knocked..." -> "knocked" starts at char index 18 -> 0.2 + 18*0.05 = 1.1s
assert.equal(knockCue.at.en, 1.1);
// "[warmly] Sói gõ cửa..." -> "gõ cửa" starts at char index 13 -> 0.2 + 13*0.05 = 0.85s
assert.equal(knockCue.at.vi, 0.85);
assert.ok([...bucketMap.keys()].some(k => k.endsWith('.align.json')), 'Stored alignment JSON in bucket');

const audit = await storyMod.auditStoryCues(afterNarrate.story);
assert.equal(audit.allFresh, true);

// 4. Cast-wide assetTask edit via advanceEdit (zero page rewrites, zero new audio clips, v1 immutable)
let modelStep = 0;
globalThis.fetch = async (url) => {
  if (String(url).includes('/chat/completions')) {
    modelStep++;
    const content = modelStep === 1
      ? JSON.stringify({
          summary: 'Change the wolf scarf to emerald across the book.',
          assetTask: { assets: ['wolfBody'], instruction: 'Recolor wolfBody scarf to #2f7a58.' },
          tasks: [],
        })
      : JSON.stringify({
          summary: 'Updated wolfBody scarf to emerald.',
          operations: [{
            op: 'setPart',
            asset: 'wolfBody',
            part: 'scarf',
            paths: [{ d: 'M -22 -72 L 22 -72 L 18 -56 L -18 -56 Z', fill: '#2f7a58' }],
          }],
        });
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw new Error('Unexpected fetch during cast-wide asset edit (audio must not regenerate!): ' + url);
};

try {
  const enq = await req(`drafts/${draft.id}/jobs`, 'POST', {
    requestId: 'rd-integrated-asset-edit-01',
    stage: 'edit',
    briefRevision: draft.brief_revision,
    versionId: savedVer.versionId,
    page: 0,
    message: 'Give the wolf an emerald scarf across the whole book.',
  });
  assert.equal(enq.status, 202, JSON.stringify(enq));
  const jobId = enq.data.id;
  env.isWorker = true;
  const workerHeaders = { Authorization: 'Bearer ' + env.STUDIO_WORKER_KEY };
  const lease = (await req('worker/claim', 'POST', {}, workerHeaders)).data;
  assert.equal(lease.id, jobId);
  let state;
  for (let i = 0; i < 6; i++) {
    const adv = (await req('worker/advance', 'POST', {
      ...lease,
      ...(state?.needsFrames ? { frames: [{ label: 'Page 1, beat 1, 1 seconds', image: 'data:image/jpeg;base64,AA==' }] } : {}),
    }, workerHeaders)).data;
    state = adv;
    if (adv.status === 'complete') break;
    assert.notEqual(adv.status, 'failed', 'Asset edit job failed: ' + adv.error);
  }
  assert.equal(state.status, 'complete');
  env.isWorker = false;

  const v1 = (await req(`versions/${savedVer.versionId}`)).data;
  const v2 = (await req(`versions/${jobId}`)).data;
  assert.equal(v1.story.assets.wolfBody.parts.scarf[0].fill, '#91635d', 'v1 snapshot stayed immutable');
  assert.equal(v2.story.assets.wolfBody.parts.scarf[0].fill, '#2f7a58', 'v2 updated shared asset');
  assert.equal(v2.story.pages[0].cues.knock.at.en, 1.1, 'v2 kept auto-synced EN cue');
} finally {
  globalThis.fetch = origFetch;
}

// 5. Regression: batches continuity refStory must carry prototypeStory.assets (fixes Gen-4 "Layer references unknown asset" crash)
{
  const gen4Draft = (await req('drafts', 'POST', { title: 'Gen-4 Asset Batch Ref Test', idea: 'Test batch continuity frames with shared assets.' })).data;
  const savedBrief = (await req(`drafts/${gen4Draft.id}/brief`, 'PUT', {
    briefRevision: gen4Draft.brief_revision,
    brief: {
      idea: 'Test batch continuity frames with shared assets.',
      studio: {
        scriptPages: {
          0: { title: 'Page 1', en: ['The wolf knocked on the door.', 'Inside waited Grandma.'], vi: ['Sói gõ cửa nhà bà.', 'Bên trong là bà đang chờ.'] },
        },
        scenePages: {
          0: { start: 'Wolf at door', action: 'Knocks', target: 'Door', trigger: 'Tap', result: 'Grandma waits' },
        },
        visual: {
          material: 'Matte paper',
          characters: 'Wolf with scarf',
          palette: ['#f2e4c7', '#6c7278'],
          prototypes: [],
          prototypeStory: integratedStory,
          qa: { status: 'passed' },
        },
        decisions: {
          story: { status: 'accepted' },
          scenes: { status: 'accepted' },
          style: { status: 'accepted' },
        },
      },
    },
  })).data;
  const enqBatch = await req(`drafts/${gen4Draft.id}/jobs`, 'POST', {
    requestId: 'rd-integrated-batch-ref-assets-01',
    stage: 'batches',
    briefRevision: savedBrief.brief_revision,
    page: 0,
    message: '',
  });
  assert.equal(enqBatch.status, 202, JSON.stringify(enqBatch));
  env.isWorker = true;
  const workerHeaders = { Authorization: 'Bearer ' + env.STUDIO_WORKER_KEY };
  const lease = (await req('worker/claim', 'POST', {}, workerHeaders)).data;
  assert.equal(lease.id, enqBatch.data.id);
  const adv = (await req('worker/advance', 'POST', lease, workerHeaders)).data;
  env.isWorker = false;
  assert.equal(adv.needsFrames, true, 'Batch job should request continuity frames without failing unknown asset validation');
  assert.ok(adv.story?.assets?.wolfBody, 'Continuity refStory must include prototypeStory.assets');
  assert.ok(adv.story?.assets?.wolfPaw, 'Continuity refStory must include all prototypeStory.assets');
}

// 6. Regression: selfhost/storage.mjs openStore must accept .align.json sidecars and expose obj.text()
{
  const { openStore } = await import('../selfhost/storage.mjs');
  const tmpDir = fs.mkdtempSync(path.join(root, '.tmp-align-store-'));
  const store = openStore(tmpDir);
  try {
    const h = 'a'.repeat(64);
    await store.BUCKET.put(`audio/${h}.mp3`, new Uint8Array([1, 2, 3]));
    await store.BUCKET.put(`audio/${h}.align.json`, JSON.stringify({ characters: ['a'], character_start_times_seconds: [0.1] }));
    const mp3 = await store.BUCKET.get(`audio/${h}.mp3`);
    assert.equal(mp3.size, 3);
    const alignObj = await store.BUCKET.get(`audio/${h}.align.json`);
    assert.ok(alignObj, 'Expected .align.json object');
    assert.deepEqual(JSON.parse(await alignObj.text()), { characters: ['a'], character_start_times_seconds: [0.1] });
    await assert.rejects(() => store.BUCKET.put('audio/bad.txt', 'nope'), /Invalid audio key/);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

console.log('PASS: integrated R&D 01+02+03 (assets, joints/hinges, speech cues, ElevenLabs /with-timestamps auto-alignment, cast-wide assetTask edit, Gen-4 batch refStory assets, and selfhost .align.json storage).');
