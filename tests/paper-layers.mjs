import assert from 'node:assert/strict';

const drawn = [];
let globalAlphaLog = [];
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false });
globalThis.Path2D = class Path2D {
  constructor(d) { this.d = d; }
};
const makeCtx = () => {
  let _alpha = 1;
  return {
    createPattern: () => 'grain-pattern',
    clearRect: () => {},
    fillRect: () => {},
    save: () => {},
    restore: () => { _alpha = 1; },
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    fill: path => { drawn.push(path.d); globalAlphaLog.push({ d: path.d, alpha: _alpha }); },
    stroke: () => {},
    set globalAlpha(v) { _alpha = v; },
    get globalAlpha() { return _alpha; }
  };
};
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: makeCtx })
};

const { createScene } = await import('../public/paper-layers.js');

function render(scene, args) {
  drawn.length = 0;
  globalAlphaLog.length = 0;
  scene.render(args);
  return { drawn: [...drawn], alphas: [...globalAlphaLog] };
}

// 1. Cross-beat poseGroup exclusivity + multi-layer sibling pose + suppression of 600ms exit ghost
const story1 = {
  pages: [{
    art: {
      background: '#ffffff',
      layers: [
        { id: 'sit-body', poseGroup: 'lady', toBeat: 1, paths: [{ d: 'sit-body', fill: '#111111' }] },
        { id: 'sit-ear', poseGroup: 'lady', toBeat: 1, paths: [{ d: 'sit-ear', fill: '#111111' }] },
        { id: 'lean-body', poseGroup: 'lady', fromBeat: 1, toBeat: 1, toTime: 3.4, paths: [{ d: 'lean-body', fill: '#222222' }] },
        { id: 'lean-ear', poseGroup: 'lady', fromBeat: 1, toBeat: 1, toTime: 3.4, paths: [{ d: 'lean-ear', fill: '#222222' }] },
        { id: 'table', paths: [{ d: 'table', fill: '#333333' }] }
      ]
    }
  }]
};
const scene1 = createScene({ getContext: makeCtx }, { story: story1 });
assert.deepEqual(render(scene1, { page: 0, beat: 0, time: 1000, enteredAt: 0, actionAt: 0 }).drawn, ['sit-body', 'sit-ear', 'table']);
assert.deepEqual(render(scene1, { page: 0, beat: 1, time: 5200, enteredAt: 0, actionAt: 5000 }).drawn, ['lean-body', 'lean-ear', 'table']);
assert.deepEqual(render(scene1, { page: 0, beat: 1, time: 9000, enteredAt: 0, actionAt: 5000 }).drawn, ['sit-body', 'sit-ear', 'table']);

// 2. 600ms departing ghost suppression when Beat-0 pose has toBeat:0 and Beat-1 pose enters
const storyGhost = {
  pages: [{
    art: {
      background: '#ffffff',
      layers: [
        { id: 'b0', poseGroup: 'tramp', toBeat: 0, paths: [{ d: 'b0', fill: '#111111' }] },
        { id: 'b1', poseGroup: 'tramp', fromBeat: 1, toBeat: 1, paths: [{ d: 'b1', fill: '#222222' }] }
      ]
    }
  }]
};
const sceneGhost = createScene({ getContext: makeCtx }, { story: storyGhost });
assert.deepEqual(render(sceneGhost, { page: 0, beat: 0, time: 1000, enteredAt: 0, actionAt: 0 }).drawn, ['b0']);
assert.deepEqual(render(sceneGhost, { page: 0, beat: 1, time: 5200, enteredAt: 0, actionAt: 5000 }).drawn, ['b1']);

// 3. Same-beat timed handoff without toTime hides poseA and renders poseB at full opacity
const storyTimed = {
  pages: [{
    art: {
      background: '#ffffff',
      layers: [
        { id: 'poseA', poseGroup: 'lady', fromTime: 0, paths: [{ d: 'poseA', fill: '#111111' }] },
        { id: 'poseB', poseGroup: 'lady', fromTime: 2.0, paths: [{ d: 'poseB', fill: '#222222' }] }
      ]
    }
  }]
};
const sceneTimed = createScene({ getContext: makeCtx }, { story: storyTimed });
assert.deepEqual(render(sceneTimed, { page: 0, beat: 0, time: 1000, enteredAt: 0, actionAt: 0 }).drawn, ['poseA']);
const handoff = render(sceneTimed, { page: 0, beat: 0, time: 2050, enteredAt: 0, actionAt: 0 });
assert.deepEqual(handoff.drawn, ['poseB']);
assert.equal(handoff.alphas[0].alpha, 1);

// 4. Multi-beat timed layer (toBeat: 1, toTime: 2.0) does NOT reset its clock and resurrect on Beat 1
const storyNoReset = {
  pages: [{
    art: {
      background: '#ffffff',
      layers: [
        { id: 'temp-look', toBeat: 1, toTime: 2.0, paths: [{ d: 'temp-look', fill: '#111111' }] },
        { id: 'backdrop', paths: [{ d: 'backdrop', fill: '#222222' }] }
      ]
    }
  }]
};
const sceneNoReset = createScene({ getContext: makeCtx }, { story: storyNoReset });
assert.deepEqual(render(sceneNoReset, { page: 0, beat: 0, time: 1000, enteredAt: 0, actionAt: 0 }).drawn, ['temp-look', 'backdrop']);
assert.deepEqual(render(sceneNoReset, { page: 0, beat: 0, time: 3000, enteredAt: 0, actionAt: 0 }).drawn, ['backdrop']);
assert.deepEqual(render(sceneNoReset, { page: 0, beat: 1, time: 4200, enteredAt: 0, actionAt: 4000 }).drawn, ['backdrop']);

// 5. Layers without poseGroup keep normal simultaneous rendering
const storyNormal = {
  pages: [{
    art: {
      background: '#ffffff',
      layers: [
        { id: 'left', paths: [{ d: 'left', fill: '#111111' }] },
        { id: 'right', fromTime: 1.0, paths: [{ d: 'right', fill: '#222222' }] }
      ]
    }
  }]
};
const sceneNormal = createScene({ getContext: makeCtx }, { story: storyNormal });
assert.deepEqual(render(sceneNormal, { page: 0, beat: 0, time: 2000, enteredAt: 0, actionAt: 0 }).drawn, ['left', 'right']);

console.log('PASS: poseGroup exclusivity, sibling pose preservation, timed handoff, no 600ms ghosting, no multi-beat timer reset, and legacy compatibility.');
