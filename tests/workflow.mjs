import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
import {story} from '../samples/lantern.mjs';
await build({entryPoints:['server/mcp.ts','server/story.ts'],outdir:'/tmp/story-workflow-test',bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'}});
const {handleMCP}=await import('/tmp/story-workflow-test/mcp.mjs');
const {passages}=await import('/tmp/story-workflow-test/story.mjs');
await build({entryPoints:['server/api.ts'],outfile:'/tmp/story-workflow-test/api.mjs',bundle:true,platform:'node',format:'esm'});
const {handleAPI}=await import('/tmp/story-workflow-test/api.mjs');
const db=new DatabaseSync(':memory:');for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
const prepare=sql=>{let params=[];return {bind(...p){params=p;return this;},async first(){return db.prepare(sql).get(...params)||null;},async all(){return {results:db.prepare(sql).all(...params)};},async run(){return {meta:db.prepare(sql).run(...params)};}};};
const env={DB:{prepare,async batch(ops){db.exec('BEGIN');try{const result=[];for(const op of ops)result.push(await op.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
async function call(name,args={},fail=false){const r=await handleMCP(new Request('https://test/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),env);const b=(await r.json()).result;if(fail){assert.equal(b.isError,true);return b;}assert.ok(!b.isError,b.content?.[0]?.text);return JSON.parse(b.content[0].text);}
async function api(path,method='GET',body){const r=await handleAPI(new Request('https://test/api/'+path,{method,headers:{'Content-Type':'application/json','Origin':'https://test','X-Parent-Review':path.endsWith('/review')?'complete-review':'approve-version'},body:body?JSON.stringify(body):undefined}),env);return {status:r.status,data:await r.json()};}
const d=await call('create_story_draft',{title:'Test story',idea:'A fox finds a firefly.'});
const args={draftId:d.id,briefRevision:1,baseVersionId:null,story,notes:'First version'};
const v1=await call('save_story_version',args);
assert.equal((await api('catalog')).data.stories.length,1,'Draft leaked to shelf');
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v1.versionId})).status,409,'Unreviewed version approved');
assert.equal((await api(`drafts/${d.id}/review`,'POST',{versionId:v1.versionId,checks:{plot:true,translation:true,visuals:true,interaction:true,narration:true}})).status,409,'Missing audio passed parent review');
await call('record_story_review',{versionId:v1.versionId,summary:'test',checks:{}},true);
await call('save_story_version',args,true); // stale base
// Narration storage is a prerequisite; provider behaviour is checked separately against real recordings.
for(const p of await passages(story))db.prepare('INSERT OR IGNORE INTO narration VALUES (?,?)').run(p.hash,new Date().toISOString());
const review={summary:'Workflow test evidence',checks:{plot:'checked',translation:'checked',visuals:'checked',interaction:'checked',narration:'checked'}};
await call('record_story_review',{versionId:v1.versionId,...review});
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v1.versionId})).status,200);
assert.equal((await api('catalog')).data.stories.length,2);
const v2=await call('save_story_version',{...args,baseVersionId:v1.versionId,notes:'Second version'});
assert.equal((await api('stories/'+d.id)).data.version,v1.versionId,'Unapproved revision replaced publication');
await call('record_story_review',{versionId:v2.versionId,...review});
await call('save_story_feedback',{draftId:d.id,versionId:v2.versionId,text:'Please make the ending warmer.'});
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v2.versionId})).status,409,'Feedback did not invalidate approval');
assert.equal((await call('get_story_draft',{draftId:d.id})).feedback.length,1);
const v3=await call('save_story_version',{...args,baseVersionId:v2.versionId,notes:'Addressed feedback'});
await call('record_story_review',{versionId:v3.versionId,...review});
await call('save_story_brief',{draftId:d.id,briefRevision:1,brief:{direction:'New direction'}});
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v3.versionId})).status,200,'Reviewed older brief should be publishable');
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v1.versionId})).status,200,'Older reviewed version should be publishable');
assert.equal((await call('get_story_draft',{draftId:d.id})).latest_version,v3.versionId,'Publishing changed latest draft');
assert.equal((await api('stories/'+d.id)).data.version,v1.versionId);
const d2=await call('create_story_draft',{title:'Parent review',idea:'Test parent review separately from publishing.'});
const vp=await call('save_story_version',{...args,draftId:d2.id});
const parentChecks={plot:true,translation:true,visuals:true,interaction:true,narration:true};
assert.equal((await api(`drafts/${d2.id}/review`,'POST',{versionId:vp.versionId,checks:{...parentChecks,narration:false}})).status,400);
assert.equal((await api(`drafts/${d.id}/review`,'POST',{versionId:vp.versionId,checks:parentChecks})).status,409);
assert.equal((await api(`drafts/${d2.id}/review`,'POST',{versionId:vp.versionId,checks:parentChecks})).status,200);
const reviewed=await call('get_story_draft',{draftId:d2.id});
assert.equal(reviewed.versions[0].review.reviewer,'parent');
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:vp.versionId})).status,409,'Cross-story publication allowed');
assert.equal(reviewed.published_version,null,'Review published without explicit approval');
assert.equal((await api(`drafts/${d2.id}/approve`,'POST',{versionId:vp.versionId})).status,200);
const ws=await call('create_story_draft',{title:'Interactive studio test',idea:'A kite is repaired.'});
const workshop=(kind,stage,content,rev=1)=>api(`drafts/${ws.id}/workshop`,'POST',{kind,stage,briefRevision:rev,page:0,content});
assert.equal((await workshop('accept','story',{})).status,400,'Empty storyboard accepted');
const pageEdit={title:'The kite',vi:['Bé sửa diều.'],en:['The child repairs the kite.']};
const savedPage=await workshop('script','story',pageEdit);
assert.equal(savedPage.status,200);
assert.equal(savedPage.data.brief.studio.scriptPages[0].vi[0],'Bé sửa diều.');
assert.equal((await workshop('script','story',pageEdit)).status,409,'Stale page overwrite accepted');
const accepted=await workshop('accept','story',{},savedPage.data.brief_revision);
assert.equal(accepted.data.brief.studio.decisions.story.status,'accepted');
assert.equal(accepted.data.latest_version,null,'Storyboard editing created a playable version');
assert.equal(accepted.data.published_version,null,'Checkpoint acceptance published a story');
assert.equal((await workshop('accept','style',{},accepted.data.brief_revision)).status,409,'Outdated style accepted after a script change');
assert.equal(savedPage.data.brief.studio.decisions.scenes.status,'outdated');
assert.equal(savedPage.data.brief.studio.decisions.batches.status,'outdated');
const scoped=await api(`drafts/${ws.id}/workshop`,'POST',{kind:'request',stage:'scenes',page:0,briefRevision:accepted.data.brief_revision,message:'Show hands tying the string.'});
assert.ok(scoped.data.feedback[0].text.startsWith('[scenes · page 1]'));
const locked=await call('save_story_brief',{draftId:ws.id,briefRevision:accepted.data.brief_revision,brief:{signaturePhrases:{phrases:[{page:1,text:'Cót ca cót két,'}]}}});
assert.equal((await workshop('script','story',pageEdit,locked.brief_revision)).status,400,'Locked quote silently removed');
console.log('PASS: interactive edits, checkpoint acceptance, quote preservation, scoped steering, version selection and shelf isolation.');
// Established-story entry saves a brief, never title-specific generated content.
const established=await api('drafts','POST',{kind:'traditional',title:'An unfamiliar established tale'});
assert.equal(established.status,201);
assert.equal(established.data.brief.creationMode,'established');
assert.equal(established.data.brief.studio,undefined,'Creation inserted a prewritten story');
assert.equal((await api('drafts','POST',{kind:'original',title:'Custom',idea:'A new idea'})).status,400);
assert.equal((await api(`drafts/${established.data.id}/generate`,'POST',{stage:'story',briefRevision:1})).status,503,'Missing model credentials were not reported');
console.log('PASS: generic story entry, disabled custom route and explicit runtime configuration failure.');
// Editing a prototype brief preserves the artwork but requires it to be revised and checked again.
const prototyped=await call('save_story_brief',{draftId:ws.id,briefRevision:locked.brief_revision,brief:{studio:{visual:{material:'Paper',characters:'A fox',palette:['#ffcc99'],prototypes:[],prototypeStory:story,qa:{status:'passed'}}}}});
const changedStyle=await api(`drafts/${ws.id}/workshop`,'POST',{kind:'style',stage:'style',briefRevision:prototyped.brief_revision,content:{material:'Matte paper',characters:'A fox with warmer colours',palette:['#cc9955'],prototypes:[]}});
assert.equal(changedStyle.status,200);
assert.deepEqual(changedStyle.data.brief.studio.visual.prototypeStory,story);
assert.equal(changedStyle.data.brief.studio.visual.qa.status,'needs_changes');
assert.equal((await api(`drafts/${ws.id}/workshop`,'POST',{kind:'accept',stage:'style',briefRevision:changedStyle.data.brief_revision})).status,400);
console.log('PASS: editing visual direction preserves prototypes and requires a fresh illustration check.');
// Parent approval is authoritative even when a historical model review failed.
const batchDraft=await call('create_story_draft',{title:'Batch scope QA',idea:'Public test fixture.'});
const batchVersion=await call('save_story_version',{draftId:batchDraft.id,briefRevision:1,baseVersionId:null,story:{...story,pages:[...story.pages,...story.pages].slice(0,4)}});
const checkedBatch=await call('save_story_brief',{draftId:batchDraft.id,briefRevision:1,brief:{studio:{batchQA:{[batchVersion.versionId+':0']:{page:0,count:2,status:'needs_changes'}}}}});
assert.equal((await api(`drafts/${batchDraft.id}/workshop`,'POST',{kind:'accept',stage:'batches',page:9,briefRevision:checkedBatch.brief_revision})).status,400);
assert.equal((await api(`drafts/${batchDraft.id}/workshop`,'POST',{kind:'accept',stage:'batches',page:0,briefRevision:checkedBatch.brief_revision})).status,200);
assert.equal((await api(`drafts/${batchDraft.id}/inspect`,'POST',{stage:'batches'})).status,409,'Retired batch inspection endpoint called a model');
console.log('PASS: parent can approve without model QA or narration; batch inspection rejects before provider access.');
// Exercise the production flow with deterministic model output; no provider calls.
const currentBatch=await call('get_story_draft',{draftId:batchDraft.id});
const fullPages=[...story.pages,...story.pages].slice(0,4);
let runtimeDraft=await call('save_story_brief',{draftId:batchDraft.id,briefRevision:currentBatch.brief_revision,brief:{studio:{scriptPages:Object.fromEntries(fullPages.map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}])),decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'outdated'}}}}});
const realFetch=globalThis.fetch;let modelPages,modelEdits,modelCallCount=0,activeModels=0,peakModels=0;
Object.assign(env,{STUDIO_API_BASE:'https://fixture.invalid/v1',STUDIO_API_KEY:'fixture-only',STUDIO_MODEL:'fixture'});
globalThis.fetch=async(_url,options)=>{modelCallCount++;const request=JSON.parse(options.body),raw=request.messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw),index=ctx.request.page-1;activeModels++;peakModels=Math.max(peakModels,activeModels);await new Promise(resolve=>setTimeout(resolve,index%2===0?40:20));activeModels--;return new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(modelEdits?{pageEdits:modelEdits.filter(e=>e.page===index+1),summary:'Focused art revision'}:{pages:[{...fullPages[index],passages:index===0?{en:['Model changed the text'],vi:['Sai lời kể']}:undefined}],summary:'Fixture page'})},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});};
async function generatedPair(page,expectStatus=200){modelPages=fullPages.slice(page,page+2);const r=await handleAPI(new Request('https://test/api/drafts/'+runtimeDraft.id+'/generate',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({briefRevision:runtimeDraft.brief_revision,stage:'batches',page})}),env);assert.equal(r.status,expectStatus);if(expectStatus!==200)return;const events=(await r.text()).trim().split('\n').map(JSON.parse);assert.ok(!events.some(e=>e.type==='error'),JSON.stringify(events));runtimeDraft=events.find(e=>e.type==='done').draft;return (await api('versions/'+runtimeDraft.latest_version)).data;}
try{
 const first=await generatedPair(0);
 assert.equal(peakModels,2,'The page requests still ran sequentially');
 assert.equal(modelCallCount,2,'Parallel generation added model calls');
 assert.deepEqual(first.story.pages,fullPages.slice(0,2),'Out-of-order completion changed page order');
 assert.equal(first.story.pages.length,2,'A rebuild retained obsolete later pages');
 await generatedPair(2,409);
 runtimeDraft=await call('save_story_brief',{draftId:runtimeDraft.id,briefRevision:runtimeDraft.brief_revision,brief:{studio:{...runtimeDraft.brief.studio,batchQA:{...runtimeDraft.brief.studio.batchQA,[first.id+':0']:{status:'passed',page:0,count:2}}}}});
 const callsBeforeApproval=modelCallCount;
 runtimeDraft=(await api(`drafts/${runtimeDraft.id}/workshop`,'POST',{kind:'accept',stage:'batches',page:0,briefRevision:runtimeDraft.brief_revision})).data;
 assert.equal(modelCallCount,callsBeforeApproval,'Parent approval triggered a model call');
 const second=await generatedPair(2);
 assert.equal(second.story.pages.length,4);
 assert.deepEqual(second.story.pages.slice(0,2),first.story.pages,'Appending changed the accepted pages');
 assert.equal(runtimeDraft.brief.studio.batchQA[second.id+':0'].status,'passed');
 assert.equal(runtimeDraft.brief.studio.batchQA[second.id+':2'].status,'pending');
 const parentApproved=await api(`drafts/${runtimeDraft.id}/workshop`,'POST',{kind:'accept',stage:'batches',page:2,briefRevision:runtimeDraft.brief_revision});assert.equal(parentApproved.status,200);runtimeDraft=parentApproved.data;
 // An art-only revision cannot change narration or untouched pages, and returns to parent review.
 const newArt=structuredClone(second.story.pages[2].art);newArt.background='#e8dcbc';
 modelEdits=[{page:3,art:newArt}];
 const rr=await handleAPI(new Request('https://test/api/drafts/'+runtimeDraft.id+'/generate',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({briefRevision:runtimeDraft.brief_revision,stage:'batches',page:2,frames:[{label:'Page 3 settled',image:'data:image/jpeg;base64,AA=='}]})}),env);
 const re=(await rr.text()).trim().split('\n').map(JSON.parse);assert.ok(!re.some(e=>e.type==='error'),JSON.stringify(re));
 runtimeDraft=re.find(e=>e.type==='done').draft;
 const revised=(await api('versions/'+runtimeDraft.latest_version)).data;
 assert.deepEqual(revised.story.pages[2],{...second.story.pages[2],art:newArt});
 for(const i of [0,1,3])assert.deepEqual(revised.story.pages[i],second.story.pages[i],'Focused art revision changed an untouched page');
 assert.deepEqual(await passages(revised.story),await passages(second.story),'Art revision invalidated cached narration');
 assert.equal(runtimeDraft.brief.studio.batchQA[revised.id+':2'].status,'pending');
 // Fail page two while page one is still running; let page one save, then resume only page two.
 modelEdits=null;let calls=[];let failSecond=true;const fixtureFetch=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{const input=JSON.parse(opts.body),raw=input.messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw);calls.push(ctx.request.page);if(ctx.request.page===2&&failSecond)throw new DOMException('timed out','TimeoutError');return fixtureFetch(url,opts);};
 async function resumePair(resume=false){const response=await handleAPI(new Request('https://test/api/drafts/'+runtimeDraft.id+'/generate',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({briefRevision:runtimeDraft.brief_revision,stage:'batches',page:0,resume})}),env);const events=(await response.text()).trim().split('\n').map(JSON.parse);runtimeDraft=(await api('drafts/'+runtimeDraft.id)).data;return events;}
 const interrupted=await resumePair();assert.equal(interrupted.find(e=>e.type==='error').errorCode,'model_timeout');
 assert.equal(runtimeDraft.brief.runtime.status,'failed');assert.equal(Object.keys(runtimeDraft.brief.runtime.partial.pages).length,1);
 assert.equal(runtimeDraft.latest_version,revised.id,'A partial pair replaced the saved version');
 failSecond=false;const resumed=await resumePair(true);assert.ok(resumed.some(e=>e.type==='done'),JSON.stringify(resumed));
 assert.deepEqual(calls,[1,2,2],'Resume regenerated a completed page');
 assert.equal(runtimeDraft.brief.runtimeRuns.at(-2).errorCode,'model_timeout');assert.equal(runtimeDraft.brief.runtimeRuns.at(-1).status,'complete');
 assert.ok(resumed.some(e=>e.type==='status'&&e.message==='Reusing saved page 1'));
}finally{globalThis.fetch=realFetch;}
console.log('PASS: changed-story rebuild, parent gate, batch append and preservation of unchanged inspected pages.');

// Exercise narration concurrency, duplicate passage reuse and partial failure without paid calls.
const audioDraft=await call('create_story_draft',{title:'Narration concurrency test',idea:'A short voice test.'});
const audioStory=structuredClone(story);
for(const lang of ['en','vi'])audioStory.pages[0].passages[lang]=audioStory.pages[0].passages[lang].map(t=>'Concurrency test: '+t);
audioStory.pages=[audioStory.pages[0],structuredClone(audioStory.pages[0])];
const audioVersion=await call('save_story_version',{draftId:audioDraft.id,briefRevision:1,baseVersionId:null,story:audioStory});
const uniqueAudio=new Set((await passages(audioStory)).map(p=>p.hash));
const audioCalls=new Map(),storedAudio=new Set();let activeAudio=0,peakAudio=0,failAudio=true;
env.ELEVENLABS_API_KEY='fixture-only';env.BUCKET={async put(key){storedAudio.add(key);}};
const firstText='[warmly] '+audioStory.pages[0].passages.en[0];
globalThis.fetch=async(url,options)=>{
 assert.ok(url.startsWith('https://api.elevenlabs.io/'));
 const {text}=JSON.parse(options.body);audioCalls.set(text,(audioCalls.get(text)||0)+1);
 activeAudio++;peakAudio=Math.max(peakAudio,activeAudio);
 await new Promise(resolve=>setTimeout(resolve,text===firstText?5:25));activeAudio--;
 if(text===firstText&&failAudio){failAudio=false;return new Response('',{status:503});}
 return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'audio/mpeg'}});
};
try{
 const failed=await api(`drafts/${audioDraft.id}/narrate`,'POST',{versionId:audioVersion.versionId});
 assert.equal(failed.status,502);assert.equal(storedAudio.size,1,'A sibling audio failure lost the successful recording');
 assert.equal(peakAudio,2,'Narration requests still ran sequentially');
 let readiness=(await api(`versions/${audioVersion.versionId}/readiness`)).data;
 while(readiness.ready<readiness.total){const result=await api(`drafts/${audioDraft.id}/narrate`,'POST',{versionId:audioVersion.versionId});assert.equal(result.status,200);readiness=result.data;}
 assert.equal(storedAudio.size,uniqueAudio.size);
 assert.equal([...audioCalls.values()].reduce((a,b)=>a+b,0),uniqueAudio.size+1,'Duplicate passages or cached clips were regenerated');
 const before=[...audioCalls.values()].reduce((a,b)=>a+b,0);
 await api(`drafts/${audioDraft.id}/narrate`,'POST',{versionId:audioVersion.versionId});
 assert.equal([...audioCalls.values()].reduce((a,b)=>a+b,0),before,'A fully cached narration made a provider call');
 console.log('PASS: two concurrent page requests, ordered results, resume only failed work; two concurrent audio clips, saved successes and no duplicate/cached generation.');
}finally{globalThis.fetch=realFetch;}

// Queue submission returns before generation. A new worker can recover a saved result.
env.STUDIO_BACKGROUND_JOBS='true';env.STUDIO_WORKER_KEY='worker-fixture';
const backgroundDraft=await call('create_story_draft',{title:'Durable pair test',idea:'A pair that survives browser closure.'});
let bg=await call('save_story_brief',{draftId:backgroundDraft.id,briefRevision:1,brief:{studio:{scriptPages:Object.fromEntries(fullPages.slice(0,2).map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}])),decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'outdated'}}}}});
async function worker(action,body={},key='worker-fixture'){
 const response=await handleAPI(new Request('https://test/api/worker/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body)}),env);
 if(response.headers.get('Content-Type')?.includes('application/x-ndjson')){const events=(await response.text()).trim().split('\n').map(JSON.parse),done=events.find(e=>e.type==='done'),error=events.find(e=>e.type==='error');return done?{status:200,data:done.result}:{status:error.status,data:{error:error.message}};}
 return {status:response.status,data:await response.json()};
}
let backgroundModelCalls=0;
globalThis.fetch=async(url,options)=>{
 backgroundModelCalls++;const body=JSON.parse(options.body),raw=body.messages[1].content,context=JSON.parse(typeof raw==='string'?raw:raw[0].text);
 return Response.json({choices:[{message:{content:JSON.stringify({pages:[fullPages[context.request.page-1]],summary:'Background fixture'})},finish_reason:'stop'}]});
};
try{
 const queued=await api(`drafts/${bg.id}/jobs`,'POST',{requestId:'durable-fixture-request-001',stage:'batches',page:0,briefRevision:bg.brief_revision});
 assert.equal(queued.status,202);assert.equal(queued.data.status,'queued');assert.equal(backgroundModelCalls,0,'Enqueue waited on a model');
 assert.equal((await api(`drafts/${bg.id}/jobs`)).data.id,queued.data.id,'Reopening could not find the job');
 const duplicate=await api(`drafts/${bg.id}/jobs`,'POST',{requestId:'durable-fixture-request-001',stage:'batches',page:0,briefRevision:bg.brief_revision});assert.equal(duplicate.data.id,queued.data.id);
 assert.equal((await api(`drafts/${bg.id}/workshop`,'POST',{kind:'request',stage:'batches',page:0,briefRevision:bg.brief_revision,message:'Change this'})).status,409,'Editing raced queued work');
 assert.equal((await worker('claim',{},'wrong-key')).status,403);
 const lease=(await worker('claim')).data;assert.equal(lease.id,queued.data.id);assert.equal((await worker('claim')).data,null,'Two workers claimed one job');
 // Simulate a worker dying after the generator saved but before the queue cursor advanced.
 const response=await handleAPI(new Request('https://test/api/drafts/'+bg.id+'/generate',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({briefRevision:bg.brief_revision,stage:'batches',page:0})}),env);
 assert.equal(response.status,409,'Legacy endpoint bypassed the active queue');
 await build({entryPoints:['server/runtime.ts'],outfile:'/tmp/story-workflow-test/runtime.mjs',bundle:true,platform:'node',format:'esm'});
 const {generateCheckpoint}=await import('/tmp/story-workflow-test/runtime.mjs');
 const generated=await generateCheckpoint(env,{draftId:bg.id,briefRevision:bg.brief_revision,stage:'batches',page:0,backgroundJobId:lease.id+':0'});await generated.text();
 assert.equal(backgroundModelCalls,2);
 db.prepare('UPDATE studio_jobs SET lease_until=0 WHERE id=?').run(lease.id);
 const replacement=(await worker('claim')).data;assert.notEqual(replacement.token,lease.token);
 assert.equal((await worker('advance',lease)).status,409,'Expired worker could still write');
 const finished=await worker('advance',replacement);assert.equal(finished.status,200,JSON.stringify(finished.data));assert.equal(finished.data.status,'complete',JSON.stringify(finished.data));
 assert.equal(backgroundModelCalls,2,'Restart regenerated pages that were already saved');
 assert.equal((await api(`jobs/${lease.id}`)).data.status,'complete','Reopened page missed completion');
 console.log('PASS: enqueue returns immediately; reopening finds the same job; lease exclusivity, stale-worker rejection and restart reuse without model calls.');
}finally{globalThis.fetch=realFetch;}

// Run the actual standalone worker against the API after submission has returned.
const {runWorker,renderPrototypeFrames}=await import('../runner/worker.mjs');
const closedBrowserDraft=(await api(`drafts/${backgroundDraft.id}`)).data;
const submitted=await api(`drafts/${closedBrowserDraft.id}/jobs`,'POST',{requestId:'durable-worker-loop-test-002',stage:'style',page:0,briefRevision:closedBrowserDraft.brief_revision});
assert.equal(submitted.status,202);
let prototypeCalls=0,inspectionCalls=0;
globalThis.fetch=async(url,options)=>{
 const {messages}=JSON.parse(options.body);
 if(messages[0].content.startsWith('You are the illustration quality reviewer')){inspectionCalls++;return Response.json({choices:[{message:{content:JSON.stringify({passed:true,summary:'Fixture inspection',issues:[]})}}]});}
 prototypeCalls++;return Response.json({choices:[{message:{content:JSON.stringify({summary:'Prototype fixture',visual:{material:'Layered paper',characters:'Consistent cast',palette:['#abcdef'],prototypeStory:{...story,pages:[story.pages[0]]}}})}}]});
};
try{
 const controller=new AbortController();
 await runWorker({origin:'https://test',siteToken:'fixture-site-token',workerKey:'worker-fixture',signal:controller.signal,renderFrames:renderPrototypeFrames,
  fetchImpl:async(url,options)=>handleAPI(new Request(url,options),env),
  onEvent:line=>{const event=JSON.parse(line);if(event.event==='complete')controller.abort();if(['failed','worker_error'].includes(event.event))throw Error(line);}
 });
 assert.equal(prototypeCalls,1,'The worker regenerated saved prototypes');assert.equal(inspectionCalls,1);
 assert.equal((await api(`jobs/${submitted.data.id}`)).data.status,'complete');
 console.log('PASS: standalone worker finishes generation and native-rendered prototype inspection without a browser connection.');
}finally{globalThis.fetch=realFetch;}

// A transient provider error retries the same durable job, retaining its good page.
const retryDraft=await call('create_story_draft',{title:'Automatic retry fixture',idea:'Recover without reopening a browser.'});
const retryBrief=await call('save_story_brief',{draftId:retryDraft.id,briefRevision:1,brief:{studio:{scriptPages:Object.fromEntries(fullPages.slice(0,2).map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}])),decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'outdated'}}}}});
let retryCalls=[],failProvider=true;
globalThis.fetch=async(url,options)=>{const ctx=JSON.parse(JSON.parse(options.body).messages[1].content),page=ctx.request.page;retryCalls.push(page);if(page===2&&failProvider)return new Response('Unavailable',{status:503});return Response.json({choices:[{message:{content:JSON.stringify({pages:[{...fullPages[page-1],passages:undefined}],summary:'Retry fixture'})}}]});};
try{
 await api(`drafts/${retryDraft.id}/jobs`,'POST',{requestId:'automatic-retry-fixture-001',stage:'batches',page:0,briefRevision:retryBrief.brief_revision});
 let lease=(await worker('claim')).data;
 let result=(await worker('advance',lease)).data;
 assert.equal(result.status,'running');assert.equal(result.state.retryCount,1);assert.ok(result.state.retryAt>Date.now());
 assert.equal((await worker('advance',lease)).data.waiting,true);assert.deepEqual(retryCalls,[1,2]);
 const saved=(await api(`drafts/${retryDraft.id}`)).data;assert.equal(Object.keys(saved.brief.runtime.partial.pages).length,1);
 // Restart during backoff: retry state survives, then only the missing page runs.
 result.state.retryAt=0;db.prepare('UPDATE studio_jobs SET state=?,lease_until=0 WHERE id=?').run(JSON.stringify(result.state),lease.id);
 lease=(await worker('claim')).data;failProvider=false;
 result=(await worker('advance',lease)).data;assert.equal(result.status,'complete',JSON.stringify(result));assert.deepEqual(retryCalls,[1,2,2]);
 console.log('PASS: HTTP 503 retries automatically after durable backoff and worker restart; saved page reused.');
}finally{globalThis.fetch=realFetch;}
for(const status of [401,503]){
 const d=await call('create_story_draft',{title:'Retry bound fixture',idea:'Provider failure fixture.'});let calls=0;
 globalThis.fetch=async()=>{calls++;return new Response('Fixture',{status});};
 try{
  await api(`drafts/${d.id}/jobs`,'POST',{requestId:'retry-bound-fixture-'+status,stage:'story',page:0,briefRevision:1});const lease=(await worker('claim')).data;
  let result;for(let i=0;i<(status===503?4:1);i++){result=(await worker('advance',lease)).data;if(result.state.retryAt){result.state.retryAt=0;db.prepare('UPDATE studio_jobs SET state=? WHERE id=?').run(JSON.stringify(result.state),lease.id);}}
  assert.equal(result.status,'failed');assert.equal(calls,status===503?4:1);
 }finally{globalThis.fetch=realFetch;}
}
console.log('PASS: retries capped at three; authentication errors do not retry.');
