import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const outDir=path.join(root,'dist/selfhost');
await build({
 absWorkingDir:root,
 entryPoints:['server/api.ts','server/story.ts','server/quality.ts'],
 outdir:'dist/selfhost',
 bundle:true,
 platform:'node',
 format:'esm',
 outExtension:{'.js':'.mjs'}
});

const storyMod=await import(path.join(outDir,'story.mjs'));
const qualityMod=await import(path.join(outDir,'quality.mjs'));
const apiMod=await import(path.join(outDir,'api.mjs'));
const {openStore}=await import('../selfhost/storage.mjs');
const {runPortfolioAudit,runVersionDiff}=await import('../runner/quality.mjs');

function makeLayer(id,extra={}){
 return {id,paths:[{d:'M 100 100 L 200 100 L 200 200 Z',fill:'#446688'}],...extra};
}

function makeGen2Story(){
 return {
  title:{en:'Legacy Garden',vi:'Khu vườn cũ'},
  description:{en:'A gentle garden tale.',vi:'Một câu chuyện vườn êm dịu.'},
  renderer:'paper-layers',
  pages:[
   {
    title:{en:'1 · Morning',vi:'1 · Buổi sáng'},
    passages:{
     en:['Bluey tapped the seesaw lightly and laughed.','The bright yellow butterfly fluttered over the tall sunflowers.'],
     vi:['Bluey khẽ chạm vào chiếc bập bênh và cười vang.','Chú bướm vàng bay lượn qua những bông hướng dương cao.']
    },
    actions:{en:['Watch butterfly'],vi:['Xem bướm bay']},
    art:{
     background:'#f4efe2',
     layers:[
      makeLayer('sky'),
      makeLayer('hero-walk',{fromBeat:0,toBeat:1,fromTime:0,toTime:2,motion:[{t:0,x:0},{t:2,x:40}]}),
      makeLayer('hero-blink',{fromBeat:0,fromTime:1.5,toTime:2.2}),
      makeLayer('flower')
     ]
    }
   },
   {
    title:{en:'Afternoon',vi:'Buổi chiều'},
    passages:{
     en:['Tap the button to see the sleepy kitten stretch in the grass. ' + 'word '.repeat(40).trim()],
     vi:['Chạm vào nút để xem chú mèo con vươn vai trên bãi cỏ.']
    },
    actions:{en:[],vi:[]},
    art:{
     background:'#efe9d8',
     layers:[makeLayer('p2-bg'),makeLayer('p2-cat'),makeLayer('p2-grass'),makeLayer('p2-sun')]
    }
   }
  ]
 };
}

// 1. auditStoryCues zero-cue semantics
{
 const gen2=storyMod.validateStory(makeGen2Story());
 const zeroAudit=await storyMod.auditStoryCues(gen2);
 assert.equal(zeroAudit.cueCount,0);
 assert.equal(zeroAudit.status,'absent');
 assert.equal(zeroAudit.allFresh,false,'0 cues must never report allFresh:true');

 const withCue=structuredClone(gen2);
 withCue.pages[0].cues={
  flap:{beat:0,phrase:{en:'seesaw',vi:'bập bênh'},at:{en:1.2,vi:1.1},verified:{en:true,vi:true}}
 };
 const verifiedAudit=await storyMod.auditStoryCues(withCue);
 assert.equal(verifiedAudit.cueCount,1);
 assert.equal(verifiedAudit.status,'verified');
 assert.equal(verifiedAudit.allFresh,true);

 withCue.pages[0].cues.flap.clipHash={en:'0'.repeat(64),vi:'0'.repeat(64)};
 const staleAudit=await storyMod.auditStoryCues(withCue);
 assert.equal(staleAudit.status,'stale');
 assert.equal(staleAudit.allFresh,false);
}

// 2. Generation detection & Tier 1 rules + notAssessed
{
 const gen2=storyMod.validateStory(makeGen2Story());
 assert.equal(qualityMod.detectGeneration(gen2),2);
 assert.equal(qualityMod.detectGeneration({renderer:'little-red',pages:[]}),null);

 const report=await qualityMod.assessStory(gen2,{versionId:'v-test'});
 assert.equal(report.rubricVersion,'q1');
 assert.equal(report.generation,2);
 assert.match(report.storyDigest,/^[0-9a-f]{64}$/);
 assert.equal(report.findings.filter(f=>f.ruleId==='timing.multi-beat-window').length,1);
 assert.equal(report.findings.filter(f=>f.ruleId==='timing.unbounded-timed-span').length,1);
 assert.equal(report.findings.filter(f=>f.ruleId==='timing.ungrouped-timed-candidate').length,2);
 assert.equal(report.findings.filter(f=>f.ruleId==='metadata.title-prefix').length,2);
 assert.equal(report.findings.filter(f=>f.ruleId==='story.dense-beat').length,1);
 // Page 1 "tapped the seesaw" must NOT false-hit; Page 2 EN+VI tap instructions MUST hit
 const tapHits=report.findings.filter(f=>f.ruleId==='story.spoken-tap-cue');
 assert.equal(tapHits.length,2);
 assert.ok(tapHits.every(f=>f.location.page===2),'Story verb "tapped the seesaw" must not false-hit');
 assert.equal(report.findings.filter(f=>f.ruleId==='animation.low-motion-page').length,1);
 assert.ok(report.notAssessed.some(n=>n.ruleId==='cues.alignment'&&n.reason==='zero-cues'));
 assert.ok(report.notAssessed.some(n=>n.ruleId==='tier2.rendered-geometry'&&n.reason==='tier2-not-run'));
 assert.ok(report.notAssessed.some(n=>n.ruleId==='poseGroup.structure'&&n.reason==='legacy-gen-2-no-pose-groups'));

 // Story digest changes on in-place cue update
 const mutated=structuredClone(gen2);
 mutated.pages[0].cues={hop:{beat:0,at:{en:1.0,vi:1.0}}};
 assert.equal(qualityMod.detectGeneration(mutated),4);
 const d1=await qualityMod.storyDigest(gen2);
 const d2=await qualityMod.storyDigest(mutated);
 assert.notEqual(d1,d2);

 // 3. Scoped knownIssues: text edit never gets visual/animation debt
 const textHints=qualityMod.scopedKnownIssues(report,{page:1,facets:['text']});
 assert.equal(textHints,undefined,'Page 1 has no story-facet findings so text edit gets zero visual/animation debt');
 const animHintsAll=qualityMod.scopedKnownIssues(report,{page:1,facets:['animation']});
 assert.ok(animHintsAll&&animHintsAll.items.length===4);
 assert.match(animHintsAll.note,/no extra edit authority/i);
 const animHintsSingle=qualityMod.scopedKnownIssues(report,{page:1,facets:['animation'],layerIds:['hero-walk']});
 assert.equal(animHintsSingle.items.length,2,'Only hero-walk findings included');
 assert.ok(animHintsSingle.items.every(i=>i.location.layerId==='hero-walk'));

 // 4. Restrained review advisories (max 2, high-confidence only)
 const adv=qualityMod.reviewAdvisories(report,undefined,2);
 assert.equal(adv.length,2);
 assert.ok(adv.every(a=>a.ruleId!=='timing.ungrouped-timed-candidate'));

 // 5. Diff quality reports: cleaning page 1 timing resolves findings with $0 TTS
 const cleaned=structuredClone(gen2);
 cleaned.pages[0].art.layers[1]={...cleaned.pages[0].art.layers[1],toBeat:0,poseGroup:'hero'};
 cleaned.pages[0].art.layers[2]={...cleaned.pages[0].art.layers[2],toBeat:0,poseGroup:'hero'};
 const afterReport=await qualityMod.assessStory(cleaned,{versionId:'v-clean'});
 const diff=await qualityMod.diffQualityReports(gen2,cleaned,report,afterReport);
 assert.equal(diff.passagesIdentical,true);
 assert.equal(diff.newAudioHashesCount,0);
 assert.equal(diff.metrics.delta.multiBeatTimedCount,-1);
 assert.equal(diff.metrics.delta.unboundedTimedCount,-1);
 assert.equal(diff.metrics.delta.ungroupedTimedCount,-2);
 assert.equal(diff.resolved.filter(f=>f.ruleId==='timing.multi-beat-window').length,1);
 assert.equal(diff.introduced.length,0);
}

// 6. Online edit integration on legacy Gen-2 story + read-only runner CLI
{
 const tmpDir=fs.mkdtempSync(path.join(root,'.tmp-quality-test-'));
 const store=openStore(tmpDir);
 const origFetch=globalThis.fetch;
 try{
  const gen2=storyMod.validateStory(makeGen2Story());
  const now=new Date().toISOString();
  const draftId='draft-quality-1';
  const v1Id='ver-quality-1';
  const brief={idea:'Legacy garden',studio:{decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'needs_review'}}}};
  store.sqlite.prepare("INSERT INTO drafts (id,user_id,title,brief,brief_revision,latest_version,published_version,created_at,updated_at) VALUES (?,'admin',?,?,1,?,?,?,?)")
   .run(draftId,'Legacy Garden',JSON.stringify(brief),v1Id,v1Id,now,now);
  store.sqlite.prepare("INSERT INTO versions (id,draft_id,number,brief_revision,story,notes,status,created_at) VALUES (?,?,1,1,?,'Initial','ready',?)")
   .run(v1Id,draftId,JSON.stringify(gen2),now);

  // Pre-seed audio for all passages so narration completes at $0 TTS
  const parts=await storyMod.passages(gen2);
  for(const p of parts){
   await store.BUCKET.put(`audio/${p.hash}.mp3`,new Uint8Array([0xff,0xfb,0x90,0x00]));
   store.sqlite.prepare('INSERT OR IGNORE INTO narration (hash,created_at) VALUES (?,?)').run(p.hash,now);
  }

  // Test read-only portfolio CLI before edit
  const audit=await runPortfolioAudit({dataDir:tmpDir,writeOut:false});
  assert.equal(audit.summary.bookCount,1);
  assert.equal(audit.summary.totals.multiBeatTimed,1);
  assert.equal(audit.summary.totals.ungroupedTimed,2);
  assert.equal(audit.summary.totals.missingAudio,0);

  // Run an online animation-only edit on Gen-2 story (must NOT block on existing violations or add extra LLM/TTS calls)
  const seenPrompts=[];
  let llmCalls=0;
  globalThis.fetch=async(url,init)=>{
   if(String(url).includes('/chat/completions')){
    llmCalls++;
    const body=JSON.parse(init.body);
    seenPrompts.push(body);
    const content=llmCalls===1
     ? JSON.stringify({
        summary:'Tidy multi-beat animation on page 1.',
        tasks:[{page:1,facets:['animation'],instruction:'Fix multi-beat timed animation on hero-walk and group hero poses.',dependsOn:[]}]
       })
     : JSON.stringify({
        summary:'Scoped hero-walk to beat 0 and added poseGroup hero.',
        operations:[
         {op:'set',id:'hero-walk',values:{toBeat:0,poseGroup:'hero'}},
         {op:'set',id:'hero-blink',values:{poseGroup:'hero'}}
        ]
       });
    return new Response(JSON.stringify({choices:[{message:{content}}]}),{status:200,headers:{'Content-Type':'application/json'}});
   }
   throw Error('Unexpected fetch during zero-audio edit: '+url);
  };

  const env={
   DB:store.DB,
   BUCKET:store.BUCKET,
   STUDIO_API_BASE:'https://mock.local/v1',
   STUDIO_API_KEY:'test-key',
   STUDIO_MODEL:'mock-model',
   STUDIO_BACKGROUND_JOBS:'true',
   STUDIO_WORKER_KEY:'worker-secret-test-key-1234',
   USER:{id:'admin',role:'admin',username:'studio'}
  };
  const jobId='job-quality-edit-0001';
  const enqReq=new Request('http://127.0.0.1/api/drafts/'+draftId+'/jobs',{
   method:'POST',
   headers:{'Content-Type':'application/json','Origin':'http://127.0.0.1'},
   body:JSON.stringify({requestId:jobId,briefRevision:1,stage:'edit',page:0,versionId:v1Id,message:'Tidy page 1 animation'})
  });
  const enqRes=await apiMod.handleAPI(enqReq,env);
  assert.equal(enqRes.status,202);

  // Worker claim + advance loop
  const workerPost=async(action,payload)=>{
   const res=await apiMod.handleAPI(new Request('http://127.0.0.1/api/worker/'+action,{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+env.STUDIO_WORKER_KEY},
    body:JSON.stringify(payload)
   }),env);
   if(res.headers.get('Content-Type')?.includes('application/x-ndjson')){
    const lines=(await res.text()).trim().split('\n').map(l=>JSON.parse(l));
    const done=lines.find(l=>l.type==='done');
    if(!done)throw Error('Missing done event: '+JSON.stringify(lines));
    return done.result;
   }
   return res.json();
  };
  const lease=await workerPost('claim',{});
  assert.equal(lease.id,jobId);
  let frames;
  for(let step=0;step<10;step++){
   const res=await workerPost('advance',{...lease,...(frames?{frames}:{})});
   frames=undefined;
   if(res.needsFrames){frames=[{label:'Page 1, beat 1, 1 seconds',image:'data:image/jpeg;base64,/9j/4AAQSkZJRg=='}];continue;}
   if(res.status==='complete')break;
  }

  assert.equal(llmCalls,2,'Exactly 2 LLM calls (plan + page edit), zero automatic extra calls');
  // Verify page 1 edit received scoped knownIssues for hero-walk only
  const pagePromptText=seenPrompts[1].messages[1].content[0].text;
  const pageCtx=JSON.parse(pagePromptText);
  assert.ok(pageCtx.knownIssues,'Edit task should receive scoped knownIssues');
  assert.ok(pageCtx.knownIssues.items.every(i=>i.location.page===1&&i.location.layerId==='hero-walk'));

  // Verify GET /api/versions/:id returns restrained advisories (max 2)
  const verRes=await apiMod.handleAPI(new Request('http://127.0.0.1/api/versions/'+jobId),env);
  const verBody=await verRes.json();
  assert.ok(Array.isArray(verBody.qualityAdvisories)&&verBody.qualityAdvisories.length<=2);

  // Verify runner diff confirms resolved violations & $0 TTS
  const vDiff=await runVersionDiff({dataDir:tmpDir,beforeId:v1Id,afterId:jobId});
  assert.equal(vDiff.diff.passagesIdentical,true);
  assert.equal(vDiff.diff.newAudioHashesCount,0);
  assert.equal(vDiff.diff.metrics.delta.multiBeatTimedCount,-1);
  assert.equal(vDiff.diff.metrics.delta.ungroupedTimedCount,-2);
 }finally{
  globalThis.fetch=origFetch;
  store.close();
  fs.rmSync(tmpDir,{recursive:true,force:true});
 }
}

console.log('PASS: Quality Assessment Framework Phase 1 (auditStoryCues zero-cue semantics, Tier 1 rules, scoped knownIssues, restrained advisories, zero-extra-call Gen-2 edit, and read-only portfolio CLI + version diff).');
