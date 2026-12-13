import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
import {story} from '../samples/lantern.mjs';
await build({entryPoints:['server/mcp.ts','server/story.ts'],outdir:'/tmp/story-workflow-test',bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'}});
const {handleMCP}=await import('/tmp/story-workflow-test/mcp.mjs');
const {passages,validateStory}=await import('/tmp/story-workflow-test/story.mjs');
await build({entryPoints:['server/api.ts'],outfile:'/tmp/story-workflow-test/api.mjs',bundle:true,platform:'node',format:'esm'});
const {handleAPI}=await import('/tmp/story-workflow-test/api.mjs');
const db=new DatabaseSync(':memory:');for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
const prepare=sql=>{let params=[];return {bind(...p){params=p;return this;},async first(){return db.prepare(sql).get(...params)||null;},async all(){return {results:db.prepare(sql).all(...params)};},async run(){return {meta:db.prepare(sql).run(...params)};}};};
const env={DB:{prepare,async batch(ops){db.exec('BEGIN');try{const result=[];for(const op of ops)result.push(await op.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}}};
async function call(name,args={},fail=false){const r=await handleMCP(new Request('https://test/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),env);const b=(await r.json()).result;if(fail){assert.equal(b.isError,true);return b;}assert.ok(!b.isError,b.content?.[0]?.text);return JSON.parse(b.content[0].text);}
async function api(path,method='GET',body){const r=await handleAPI(new Request('https://test/api/'+path,{method,headers:{'Content-Type':'application/json','Origin':'https://test','X-Parent-Review':path.endsWith('/review')?'complete-review':path.endsWith('/unpublish')?'unpublish-version':'approve-version'},body:body?JSON.stringify(body):undefined}),env);return {status:r.status,data:await r.json()};}
const d=await call('create_story_draft',{title:'Test story',idea:'A fox finds a firefly.'});
const args={draftId:d.id,briefRevision:1,baseVersionId:null,story,notes:'First version'};
const v1=await call('save_story_version',args);
assert.equal((await api('catalog')).data.stories.length,0,'Draft leaked to shelf');
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v1.versionId})).status,409,'Unreviewed version approved');
assert.equal((await api(`drafts/${d.id}/review`,'POST',{versionId:v1.versionId,checks:{plot:true,translation:true,visuals:true,interaction:true,narration:true}})).status,409,'Missing audio passed parent review');
await call('record_story_review',{versionId:v1.versionId,summary:'test',checks:{}},true);
await call('save_story_version',args,true); // stale base
// Narration storage is a prerequisite; provider behaviour is checked separately against real recordings.
for(const p of await passages(story))db.prepare('INSERT OR IGNORE INTO narration VALUES (?,?)').run(p.hash,new Date().toISOString());
const review={summary:'Workflow test evidence',checks:{plot:'checked',translation:'checked',visuals:'checked',interaction:'checked',narration:'checked'}};
await call('record_story_review',{versionId:v1.versionId,...review});
assert.equal((await api(`drafts/${d.id}/approve`,'POST',{versionId:v1.versionId})).status,200);
assert.equal((await api('catalog')).data.stories.length,1);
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
const bulkReadiness=await api(`drafts/${d.id}/readiness`);
assert.equal(bulkReadiness.status,200);
assert.deepEqual(bulkReadiness.data[v1.versionId],(await api(`versions/${v1.versionId}/readiness`)).data);
assert.equal(Object.keys(bulkReadiness.data).length,3);
assert.equal((await api('drafts/missing-draft-id/readiness')).status,404);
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
assert.equal((await handleAPI(new Request(`https://test/api/drafts/${d2.id}/unpublish`,{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://test'},body:JSON.stringify({versionId:vp.versionId})}),env)).status,403,'Unpublish allowed without workspace header');
assert.equal((await api(`drafts/${d2.id}/unpublish`,'POST',{versionId:vp.versionId})).status,200);
assert.ok(!(await api('catalog')).data.stories.some(s=>s.id===d2.id),'Unpublished story remained on shelf');
assert.equal((await api('stories/'+d2.id)).status,404,'Unpublished story package still served');
const unpublishedDraft=await call('get_story_draft',{draftId:d2.id});
assert.equal(unpublishedDraft.published_version,null);assert.equal(unpublishedDraft.versions.length,1,'Unpublish removed saved version');
assert.equal((await api(`drafts/${d2.id}/unpublish`,'POST',{versionId:vp.versionId})).status,409,'Repeated unpublish succeeded');
assert.equal((await api(`drafts/${d2.id}/approve`,'POST',{versionId:vp.versionId})).status,200,'Re-publish after unpublish failed');
assert.ok((await api('catalog')).data.stories.some(s=>s.id===d2.id),'Re-published story missing from shelf');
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
assert.equal((await workshop('accept','style',{},accepted.data.brief_revision)).status,400,'Style without prototypes accepted');
assert.equal(savedPage.data.brief.studio.decisions.scenes.status,'outdated');
assert.equal(savedPage.data.brief.studio.decisions.batches.status,'outdated');
const scoped=await api(`drafts/${ws.id}/workshop`,'POST',{kind:'request',stage:'scenes',page:0,briefRevision:accepted.data.brief_revision,message:'Show hands tying the string.'});
assert.ok(scoped.data.feedback[0].text.startsWith('[scenes · page 1]'));
const locked=await call('save_story_brief',{draftId:ws.id,briefRevision:accepted.data.brief_revision,brief:{signaturePhrases:{phrases:[{page:1,text:'Cót ca cót két,'},{page:1,text:'Giữ nguyên câu này.'}]}}});
const unlocked=await workshop('remove_quote','story',{page:1,language:'vi',text:'Giữ nguyên câu này.'},locked.brief_revision);
assert.equal(unlocked.status,200);assert.equal(unlocked.data.brief.signaturePhrases.phrases.length,1);
const manualQuoteEdit=await workshop('script','story',pageEdit,unlocked.data.brief_revision);
assert.equal(manualQuoteEdit.status,200,'Parent manual edit blocked by locked quote');
assert.equal(manualQuoteEdit.data.brief.signaturePhrases.phrases.length,0,'Replaced quote was not pruned after parent edit');
console.log('PASS: interactive edits, checkpoint acceptance, unlockable quotes, scoped steering, version selection and shelf isolation.');
// Established-story entry saves a brief, never title-specific generated content.
const established=await api('drafts','POST',{kind:'traditional',title:'An unfamiliar established tale'});
assert.equal(established.status,201);
assert.equal(established.data.brief.creationMode,'established');
assert.equal(established.data.brief.studio,undefined,'Creation inserted a prewritten story');
assert.equal((await api('drafts','POST',{kind:'original',title:'Custom',idea:'A new idea'})).status,400);
assert.equal((await api(`drafts/${established.data.id}/generate`,'POST',{stage:'story',briefRevision:1})).status,503,'Missing model credentials were not reported');
console.log('PASS: generic story entry, disabled custom route and explicit runtime configuration failure.');
// Editing a prototype brief preserves the artwork; QA stays advisory so parent approval is always authoritative.
const prototyped=await call('save_story_brief',{draftId:ws.id,briefRevision:manualQuoteEdit.data.brief_revision,brief:{studio:{visual:{material:'Paper',characters:'A fox',palette:['#ffcc99'],prototypes:[],prototypeStory:story,qa:{status:'passed'}}}}});
const changedStyle=await api(`drafts/${ws.id}/workshop`,'POST',{kind:'style',stage:'style',briefRevision:prototyped.brief_revision,content:{material:'Matte paper',characters:'A fox '.repeat(800),palette:['#cc9955','#fff','#385d5088'],prototypes:[]}});
assert.equal(changedStyle.status,200);
assert.deepEqual(changedStyle.data.brief.studio.visual.prototypeStory,story);
assert.equal(changedStyle.data.brief.studio.visual.qa.status,'needs_changes');
assert.equal((await api(`drafts/${ws.id}/workshop`,'POST',{kind:'accept',stage:'style',briefRevision:changedStyle.data.brief_revision})).status,200);
console.log('PASS: editing visual direction preserves prototypes, allows 6000-char guide and 3/6/8-digit hex, and parent can approve without QA veto.');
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
let runtimeDraft=await call('save_story_brief',{draftId:batchDraft.id,briefRevision:currentBatch.brief_revision,brief:{studio:{bookMeta:{title:{en:'Bilingual Fixture Book',vi:'Truyện Thử Song Ngữ'},description:{en:'A short bilingual test story.',vi:'Một truyện thử nghiệm song ngữ.'}},scriptPages:Object.fromEntries(fullPages.map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}])),decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'outdated'}}}}});
const realFetch=globalThis.fetch;let modelPages,modelEdits,modelCallCount=0,activeModels=0,peakModels=0;
Object.assign(env,{STUDIO_API_BASE:'https://fixture.invalid/v1',STUDIO_API_KEY:'fixture-only',STUDIO_MODEL:'fixture'});
globalThis.fetch=async(_url,options)=>{modelCallCount++;const request=JSON.parse(options.body),raw=request.messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw),index=ctx.request.page-1;activeModels++;peakModels=Math.max(peakModels,activeModels);await new Promise(resolve=>setTimeout(resolve,index%2===0?40:20));activeModels--;return new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(modelEdits?{pageEdits:modelEdits.filter(e=>e.page===index+1),summary:'Focused art revision'}:{pages:[{...fullPages[index],passages:index===0?{en:['Model changed the text'],vi:['Sai lời kể']}:undefined}],summary:'Fixture page'})},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});};
async function generatedPair(page,expectStatus=200){modelPages=fullPages.slice(page,page+2);const r=await handleAPI(new Request('https://test/api/drafts/'+runtimeDraft.id+'/generate',{method:'POST',headers:{Origin:'https://test','Content-Type':'application/json'},body:JSON.stringify({briefRevision:runtimeDraft.brief_revision,stage:'batches',page})}),env);assert.equal(r.status,expectStatus);if(expectStatus!==200)return;const events=(await r.text()).trim().split('\n').map(JSON.parse);assert.ok(!events.some(e=>e.type==='error'),JSON.stringify(events));runtimeDraft=events.find(e=>e.type==='done').draft;return (await api('versions/'+runtimeDraft.latest_version)).data;}
try{
 const first=await generatedPair(0);
 assert.deepEqual(first.story.title,{en:'Bilingual Fixture Book',vi:'Truyện Thử Song Ngữ'});
 assert.deepEqual(first.story.description,{en:'A short bilingual test story.',vi:'Một truyện thử nghiệm song ngữ.'});
 assert.equal(peakModels,2,'The page requests still ran sequentially');
 assert.equal(modelCallCount,2,'Parallel generation added model calls');
 assert.deepEqual(first.story.pages.slice(0,2),fullPages.slice(0,2),'Out-of-order completion changed page order');
 assert.equal(first.story.pages.length,4,'Non-destructive batch update wiped previously illustrated pages');
 runtimeDraft=await call('save_story_brief',{draftId:runtimeDraft.id,briefRevision:runtimeDraft.brief_revision,brief:{studio:{...runtimeDraft.brief.studio,batchQA:{...runtimeDraft.brief.studio.batchQA,[first.id+':0']:{status:'passed',page:0,count:2}}}}});
 const callsBeforeApproval=modelCallCount;
 runtimeDraft=(await api(`drafts/${runtimeDraft.id}/workshop`,'POST',{kind:'accept',stage:'batches',page:0,briefRevision:runtimeDraft.brief_revision})).data;
 assert.equal(modelCallCount,callsBeforeApproval,'Parent approval triggered a model call');
 const second=await generatedPair(2);
 assert.equal(second.story.pages.length,4);
 assert.deepEqual(second.story.pages.slice(0,2),first.story.pages.slice(0,2),'Updating batch 2 changed the accepted pages');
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
const audioCalls=new Map(),storedAudio=new Set();let activeAudio=0,peakAudio=0,failAudio=true;const audioVoices=[];
env.ELEVENLABS_API_KEY='fixture-only';env.BUCKET={async put(key){storedAudio.add(key);}};
const firstText='[warmly] '+audioStory.pages[0].passages.en[0];
globalThis.fetch=async(url,options)=>{
 const s=String(url);
 assert.ok(s.startsWith('https://api.elevenlabs.io/v1/text-to-speech/'),'Unexpected URL: '+url);
 const voiceId=decodeURIComponent(s.split('/v1/text-to-speech/')[1].split('?')[0].split('/')[0]);
 const payload=JSON.parse(options.body);
 audioVoices.push({voiceId,modelId:payload.model_id,lang:payload.language_code});
 const {text}=payload;audioCalls.set(text,(audioCalls.get(text)||0)+1);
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
 assert.ok(audioVoices.some(v=>v.lang==='en'&&v.voiceId==='EXAVITQu4vr4xnSDxMaL'&&v.modelId==='eleven_v4'));
 assert.ok(audioVoices.some(v=>v.lang==='vi'&&v.voiceId==='EXAVITQu4vr4xnSDxMaL'&&v.modelId==='eleven_v4'));
 const turboStory={...structuredClone(story),narration:{gender:'female',provider:'ElevenLabs',model:'eleven_v4_turbo',voice:'Jessica / Miu',voiceId:'cgSgspJ2msm6clMCkdW9',voices:{en:{voice:'Jessica',voiceId:'cgSgspJ2msm6clMCkdW9',model:'eleven_v4_turbo'},vi:{voice:'Miu',voiceId:'vYnMuinClqfOOpN98jlU',model:'eleven_v4_turbo'}}}};
 const validatedTurbo=validateStory(turboStory);
 assert.equal(validatedTurbo.narration.voiceId,'cgSgspJ2msm6clMCkdW9');
 assert.equal(validatedTurbo.narration.model,'eleven_v4_turbo');
 assert.deepEqual(await passages(validatedTurbo),await passages(turboStory),'Visual edit on existing Jessica/Miu story invalidated its cached audio hashes');
 const freshStory=validateStory(structuredClone(story));
 assert.equal(freshStory.narration.voiceId,'EXAVITQu4vr4xnSDxMaL');
 assert.equal(freshStory.narration.model,'eleven_v4');
 const before=[...audioCalls.values()].reduce((a,b)=>a+b,0);
 await api(`drafts/${audioDraft.id}/narrate`,'POST',{versionId:audioVersion.versionId});
 assert.equal([...audioCalls.values()].reduce((a,b)=>a+b,0),before,'A fully cached narration made a provider call');
 // Verify ELEVENLABS_API_KEY_2 fallback when primary key returns 429/quota error.
 const fbDraft=await call('create_story_draft',{title:'Fallback key test',idea:'Fallback key test.'});
 const fbStory=structuredClone(story);fbStory.pages=[structuredClone(story.pages[0])];
 fbStory.pages[0].passages.en=['Fallback key english line.'];fbStory.pages[0].passages.vi=['Câu thử khóa dự phòng.'];fbStory.pages[0].actions={en:[],vi:[]};
 const fbVer=await call('save_story_version',{draftId:fbDraft.id,briefRevision:1,baseVersionId:null,story:fbStory});
 const seenKeys=[];env.ELEVENLABS_API_KEY_2='fixture-fallback';
 globalThis.fetch=async(_url,options)=>{
  const k=options.headers['xi-api-key'];seenKeys.push(k);
  if(k==='fixture-only')return new Response('',{status:429});
  return new Response(new Uint8Array([4,5,6]),{headers:{'Content-Type':'audio/mpeg'}});
 };
 const fbRes=await api(`drafts/${fbDraft.id}/narrate`,'POST',{versionId:fbVer.versionId});
 delete env.ELEVENLABS_API_KEY_2;
 assert.equal(fbRes.status,200);assert.equal(fbRes.data.remaining,0);
 assert.ok(seenKeys.includes('fixture-only')&&seenKeys.includes('fixture-fallback'),'Fallback key was not tried after primary failure');
 console.log('PASS: two concurrent page requests, ordered results, resume only failed work; two concurrent audio clips, saved successes, fallback key and no duplicate/cached generation.');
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

// Planned edits use one small submission, worker-rendered context and bounded patches.
await build({entryPoints:['server/edits.ts'],outfile:'/tmp/story-workflow-test/edits.mjs',bundle:true,platform:'node',format:'esm'});
const {applyEdit,validateEditPlan}=await import('/tmp/story-workflow-test/edits.mjs');
const editDraft=await call('create_story_draft',{title:'Planned edit fixture',idea:'Make only the requested change.'});
const editPages=structuredClone(fullPages);
const duplicate=structuredClone(editPages[1].art.layers[0]);duplicate.id='duplicate-pig';editPages[1].art.layers.push(duplicate);
const editBase=await call('save_story_version',{draftId:editDraft.id,briefRevision:1,baseVersionId:null,story:{...story,pages:editPages},notes:'Fixture before edit'});
const editBrief=await call('save_story_brief',{draftId:editDraft.id,briefRevision:1,brief:{studio:{scriptPages:Object.fromEntries(editPages.map((p,i)=>[i,{title:p.title.vi,en:p.passages.en,vi:p.passages.vi}])),decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'needs_review'},['batch:'+editBase.versionId+':2']:{status:'accepted'}},batchQA:{[editBase.versionId+':0']:{page:0,count:2},[editBase.versionId+':2']:{page:2,count:2}}}}});
let plannerCalls=0,editCalls=0,editTaskPages=[];
const modelAnswer=value=>Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
globalThis.fetch=async(url,options)=>{
 const {messages}=JSON.parse(options.body);if(messages[0].content.includes('parent’s story edit planner')){plannerCalls++;return modelAnswer({summary:'Remove only the duplicate pig on page 2.',tasks:[{page:2,facets:['visuals'],instruction:'Remove duplicate-pig.',dependsOn:[]}]});}
 editCalls++;const raw=messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw);editTaskPages.push(ctx.task.page);
 assert.ok(ctx.frameLabels.every(label=>label.startsWith('Page 2,')),'Worker frames lost absolute page numbers');
 return modelAnswer({summary:'Removed the extra pig.',operations:[{op:'remove',id:'duplicate-pig'}]});
};
try{
 const request={requestId:'planned-edit-fixture-001',stage:'edit',page:0,contextPage:1,versionId:editBase.versionId,briefRevision:editBrief.brief_revision,message:'Remove the extra pig in the straw house.'};
 const queued=await api(`drafts/${editDraft.id}/jobs`,'POST',request);assert.equal(queued.status,202);assert.equal(plannerCalls,0);
 assert.equal((await api(`drafts/${editDraft.id}/jobs`,'POST',request)).data.id,queued.data.id);
 assert.equal(db.prepare('SELECT count(*) n FROM feedback WHERE id=?').get(request.requestId).n,1);
 assert.ok(!JSON.parse(db.prepare('SELECT request FROM studio_jobs WHERE id=?').get(request.requestId).request).frames,'Browser uploaded frames');
 let lease=(await worker('claim')).data;let result=(await worker('advance',lease)).data;
 assert.equal(result.state.phase,'edit_work');assert.equal(plannerCalls,1);
 // Restart after the plan: never plan again.
 db.prepare('UPDATE studio_jobs SET lease_until=0 WHERE id=?').run(lease.id);lease=(await worker('claim')).data;
 const needs=(await worker('advance',lease)).data;assert.equal(needs.needsFrames,true);assert.equal(needs.story.pages.length,1);assert.deepEqual(needs.story.pages[0],editPages[1]);
 const frames=await renderPrototypeFrames(needs.story);
 result=(await worker('advance',{...lease,frames})).data;assert.equal(result.state.phase,'narration',JSON.stringify(result));
 assert.equal(plannerCalls,1);assert.equal(editCalls,1);assert.deepEqual(editTaskPages,[2]);
 const edited=(await api('versions/'+result.state.versionId)).data;
 assert.equal(edited.story.pages[1].art.layers.length,editPages[1].art.layers.length-1);
 for(const i of [0,2,3])assert.deepEqual(edited.story.pages[i],editPages[i]);
 assert.deepEqual(edited.story.pages[1].art.layers,editPages[1].art.layers.slice(0,-1));
 assert.deepEqual(await passages(edited.story),await passages({...story,pages:editPages}),'Visual edit invalidated narration');
 const after=(await api('drafts/'+editDraft.id)).data;
 assert.equal(after.brief.studio.decisions['batch:'+edited.id+':2'].status,'accepted');assert.equal(after.brief.editResult.baseVersionId,editBase.versionId);
 assert.equal(after.brief_revision,edited.brief_revision,'Composite brief and version are inconsistent');
 result=(await worker('advance',lease)).data;assert.equal(result.status,'complete');
 // Simulate lost response after commit: same version, no repeated worker work.
 const row=db.prepare('SELECT state FROM studio_jobs WHERE id=?').get(lease.id),savedState=JSON.parse(row.state);savedState.phase='edit_work';
 db.prepare("UPDATE studio_jobs SET status='running',state=? WHERE id=?").run(JSON.stringify(savedState),lease.id);
 result=(await worker('advance',lease)).data;assert.equal(result.state.versionId,edited.id);assert.equal(editCalls,1);
 await worker('advance',lease);
 console.log('PASS: one-page planner edit, atomic/idempotent submission, native worker frames, restart reuse, untouched layers/pages/audio, atomic composite version.');
}finally{globalThis.fetch=realFetch;}

assert.throws(()=>applyEdit(editPages[0],{facets:['animation']},{summary:'Bad rewrite',content:{title:{en:'New',vi:'Mới'}}}),/outside/);
const sampleVisualPage=structuredClone(editPages[0]);sampleVisualPage.art.layers[0]={...sampleVisualPage.art.layers[0],id:'layer-0',toBeat:1,pivotX:10,pivotY:20,fromTime:1.2,motion:[{t:0,rotate:0},{t:1,rotate:4}]};
const visualSetOk=applyEdit(sampleVisualPage,{facets:['visuals']},{summary:'Move, retime, and tweak translucent paths in unified art scope',operations:[{op:'set',id:'layer-0',values:{id:'layer-0',poseGroup:'hero',fromBeat:0,toBeat:1,fromTime:1.2,toTime:null,x:15,y:-8,pivotX:30,pivotY:40,motion:[{rotate:0,t:0},{rotate:9,t:1}],paths:[{d:'M0 0 L10 10 Z',fill:'#385d5088'}]},unset:['delay']}]});
assert.equal(visualSetOk.page.art.layers[0].x,15);assert.equal(visualSetOk.page.art.layers[0].pivotX,30);assert.equal(visualSetOk.page.art.layers[0].toBeat,1);assert.equal(visualSetOk.page.art.layers[0].poseGroup,'hero');assert.equal(visualSetOk.page.art.layers[0].motion[1].rotate,9);
assert.throws(()=>applyEdit(sampleVisualPage,{facets:['visuals']},{summary:'Bad poseGroup',operations:[{op:'set',id:'layer-0',values:{poseGroup:'bad space'}}]}),/poseGroup/);
const {motion:_m,toBeat:_tb,fromTime:_ft,...strippedLayer}=sampleVisualPage.art.layers[0];
const visualReplaceOk=applyEdit(sampleVisualPage,{facets:['visuals']},{summary:'Replace geometry keeping omitted timing intact',operations:[{op:'replace',id:'layer-0',layer:{...strippedLayer,pivotX:55,pivotY:65}}]});
assert.equal(visualReplaceOk.page.art.layers[0].pivotX,55);
assert.deepEqual(visualReplaceOk.page.art.layers[0].motion,sampleVisualPage.art.layers[0].motion);
assert.equal(visualReplaceOk.page.art.layers[0].toBeat,1);assert.equal(visualReplaceOk.page.art.layers[0].fromTime,1.2);
assert.throws(()=>applyEdit(sampleVisualPage,{facets:['visuals']},{summary:'Unsupported opacity key',operations:[{op:'set',id:'layer-0',values:{opacity:0.5}}]}),/outside.*opacity/);
assert.throws(()=>applyEdit(sampleVisualPage,{facets:['visuals']},{summary:'Bad unset shape',operations:[{op:'set',id:'layer-0',unset:'motion'}]}),e=>e?.status===400);
assert.throws(()=>validateEditPlan({summary:'Cycle',tasks:[{page:1,facets:['visuals'],instruction:'Edit',dependsOn:[2]},{page:2,facets:['visuals'],instruction:'Edit',dependsOn:[1]}]},2),/cycle/);
assert.equal(validateEditPlan({summary:'Already done.',unchanged:true,tasks:[]},2).unchanged,true);
const voiced=applyEdit(editPages[0],{facets:['voice']},{summary:'Calmer Vietnamese delivery.',voice:{vi:'calm'}}).page;
const oldClips=await passages({...story,pages:[editPages[0]]}),newClips=await passages({...story,pages:[voiced]});
assert.ok(newClips.filter(p=>p.language==='en').every(p=>oldClips.some(o=>o.hash===p.hash)));
assert.ok(newClips.filter(p=>p.language==='vi').every(p=>!oldClips.some(o=>o.hash===p.hash)));
const splitPage=applyEdit(editPages[0],{facets:['text','visuals','animation']},{summary:'Split into 3 moments.',content:{passages:{en:['Moment 1.','Moment 2.','Moment 3.'],vi:['Khoảnh khắc 1.','Khoảnh khắc 2.','Khoảnh khắc 3.']},actions:{en:['Next moment','Final moment'],vi:['Tiếp theo','Khoảnh khắc cuối']}},operations:[{op:'set',id:editPages[0].art.layers[0].id||'studio-layer-0',values:{fromBeat:0,toBeat:2}}]}).page;
assert.equal(splitPage.passages.en.length,3);assert.equal(splitPage.actions.en.length,2);
assert.throws(()=>applyEdit(editPages[0],{facets:['text']},{summary:'Split without art scope.',content:{passages:{en:['Moment 1.','Moment 2.','Moment 3.'],vi:['Khoảnh khắc 1.','Khoảnh khắc 2.','Khoảnh khắc 3.']},actions:{en:['Next moment','Final moment'],vi:['Tiếp theo','Khoảnh khắc cuối']}}}),/visual\/animation scope/);
// Ambiguous comments stop at a durable question without changing the version.
const questionDraft=(await api('drafts/'+editDraft.id)).data;let questionCalls=0;
globalThis.fetch=async()=>{questionCalls++;return modelAnswer({summary:'Need a narrator choice.',question:'Only Sarah is configured. Would you like calmer delivery from her?',tasks:[]});};
try{
 await api(`drafts/${editDraft.id}/jobs`,'POST',{requestId:'planned-question-fixture',stage:'edit',page:0,versionId:questionDraft.latest_version,briefRevision:questionDraft.brief_revision,message:'Use another voice.'});
 const lease=(await worker('claim')).data,result=(await worker('advance',lease)).data;
 assert.equal(result.status,'complete');assert.equal(result.state.phase,'edit_question');assert.equal(questionCalls,1);
 assert.equal((await api('drafts/'+editDraft.id)).data.latest_version,questionDraft.latest_version);
}finally{globalThis.fetch=realFetch;}
console.log('PASS: scope enforcement, dependency validation, language-specific audio reuse and durable clarification without edits.');

// A composite edit saves good siblings, resumes only failed work, then executes dependencies.
const composite=(await api('drafts/'+editDraft.id)).data;const compositeBase=(await api('versions/'+composite.latest_version)).data;
let failComposite=true,compositePlanning=0,compositeCalls=[],recorded=[];
globalThis.fetch=async(url,options)=>{
 if(String(url).includes('elevenlabs.io')){recorded.push(JSON.parse(options.body).text);return new Response(new Uint8Array([1,2,3]));}
 const {messages}=JSON.parse(options.body);
 if(messages[0].content.includes('parent’s story edit planner')){compositePlanning++;return modelAnswer({summary:'Change page 1 wording, page 2 colour, and page 3 motion.',tasks:[{page:1,facets:['text','voice'],instruction:'Change first English passage and calm Vietnamese.',dependsOn:[]},{page:2,facets:['visuals'],instruction:'Change the background.',dependsOn:[]},{page:3,facets:['animation'],instruction:'Move the first layer after page 2 is ready.',dependsOn:[2]}]});}
 const raw=messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw),p=ctx.task.page;compositeCalls.push(p);
 if(p===2&&failComposite)return new Response('Unavailable',{status:503});
 if(p===1){const text=structuredClone(ctx.page.passages);text.en[0]='An updated first sentence.';return modelAnswer({summary:'Changed one sentence and Vietnamese delivery.',content:{passages:text},voice:{vi:'calm'}});}
 if(p===2)return modelAnswer({summary:'Changed the background only.',background:'#aabbcc'});
 assert.equal(ctx.dependencies[0].pageNumber,2);assert.equal(ctx.dependencies[0].result.page.art.background,'#aabbcc');
 return modelAnswer({summary:'Moved the first layer.',operations:[{op:'set',id:ctx.page.art.layers[0].id,values:{x:12}}]});
};
try{
 await api(`drafts/${editDraft.id}/jobs`,'POST',{requestId:'planned-composite-fixture',stage:'edit',page:0,versionId:composite.latest_version,briefRevision:composite.brief_revision,message:'Make the three requested changes.'});
 const lease=(await worker('claim')).data;await worker('advance',lease);
 let next=(await worker('advance',lease)).data;assert.equal(next.story.pages.length,1);
 let result=(await worker('advance',{...lease,frames:await renderPrototypeFrames(next.story)})).data;
 assert.equal(result.status,'running');assert.equal(result.state.retryCount,1);assert.deepEqual(result.state.completedPages,[1]);
 let state=JSON.parse(db.prepare('SELECT state FROM studio_jobs WHERE id=?').get(lease.id).state);state.retryAt=0;db.prepare('UPDATE studio_jobs SET state=? WHERE id=?').run(JSON.stringify(state),lease.id);failComposite=false;
 next=(await worker('advance',lease)).data;assert.equal(next.story.pages.length,1);
 await worker('advance',{...lease,frames:await renderPrototypeFrames(next.story)});
 next=(await worker('advance',lease)).data;assert.equal(next.story.pages.length,1);
 result=(await worker('advance',{...lease,frames:await renderPrototypeFrames(next.story)})).data;assert.equal(result.state.phase,'narration');
 while(result.status==='running')result=(await worker('advance',lease)).data;
 assert.equal(result.status,'complete');assert.equal(compositePlanning,1);assert.deepEqual(compositeCalls,[1,2,2,3]);
 const after=(await api('versions/'+result.state.versionId)).data;
 assert.deepEqual(after.story.pages[3],compositeBase.story.pages[3]);
 const beforeHashes=new Set((await passages(compositeBase.story)).map(p=>p.hash));const changed=(await passages(after.story)).filter(p=>!beforeHashes.has(p.hash));
 assert.equal(recorded.length,new Set(changed.map(p=>p.hash)).size,'Narration regenerated unaffected clips');
 assert.ok(recorded.includes('[warmly] An updated first sentence.'));assert.ok(recorded.some(t=>t.startsWith('[calmly] ')));
 assert.equal((await api('drafts/'+editDraft.id)).data.brief.studio.scriptPages[0].en[0],'An updated first sentence.');
 console.log('PASS: composite text/visual/animation/voice edit, dependency ordering, transient failure reuses successful sibling, only changed audio generated.');
}finally{globalThis.fetch=realFetch;}

// Visual edit validation failure runs 1 bounded self-correction turn with previousError, and manual Retry preserves sibling outputs & concurrent safety.
const selfHealDraft=(await api('drafts/'+editDraft.id)).data;const selfHealCalls=[];let p2Attempts=0,seenPrevError=null;
globalThis.fetch=async(url,options)=>{
 if(String(url).includes('elevenlabs.io'))return new Response(new Uint8Array([1,2,3]));
 const {messages}=JSON.parse(options.body);
 if(messages[0].content.includes('parent’s story edit planner'))return modelAnswer({summary:'Refine pages 1 and 2.',tasks:[{page:1,facets:['visuals'],instruction:'Tint page 1 background.',dependsOn:[]},{page:2,facets:['visuals'],instruction:'Adjust page 2 silhouette.',dependsOn:[]}]});
 assert.ok(!messages[0].content.includes('STORY = {title:'),'Visual edit executor received full story generation paperFormat');
 const raw=messages[1].content,ctx=JSON.parse(Array.isArray(raw)?raw[0].text:raw),p=ctx.task.page;selfHealCalls.push(p);
 if(p===1)return modelAnswer({summary:'Updated page 1 background.',background:'#f4ead2'});
 p2Attempts++;seenPrevError=ctx.previousError||null;
 if(p2Attempts<=2)return modelAnswer({summary:'Bad unsupported property',operations:[{op:'set',id:ctx.page.art.layers[0].id,values:{opacity:0.5}}]});
 return modelAnswer({summary:'Fixed page 2 placement only.',operations:[{op:'set',id:ctx.page.art.layers[0].id,values:{pivotX:42}}]});
};
try{
 const jobReq={requestId:'self-heal-edit-fixture',stage:'edit',page:0,versionId:selfHealDraft.latest_version,briefRevision:selfHealDraft.brief_revision,message:'Refine pages 1 and 2 visuals.'};
 await api(`drafts/${editDraft.id}/jobs`,'POST',jobReq);
 let lease=(await worker('claim')).data;await worker('advance',lease);
 const need=await worker('advance',lease);const failed=(await worker('advance',{...lease,frames:await renderPrototypeFrames(need.data.story)})).data;
 assert.equal(failed.status,'failed');assert.ok(failed.error.includes('opacity'));assert.deepEqual(failed.state.completedPages,[1]);
 assert.ok(seenPrevError?.includes('opacity'),'In-job self-correction missed previousError');
 const [r1,r2]=await Promise.all([api(`drafts/${editDraft.id}/retry-edit`,'POST',{jobId:jobReq.requestId}),api(`drafts/${editDraft.id}/retry-edit`,'POST',{jobId:jobReq.requestId})]);
 assert.equal(r1.status,202);assert.equal(r2.status,202);
 lease=(await worker('claim')).data;const need2=await worker('advance',lease);assert.equal(need2.data.story.pages.length,1);
 let done=(await worker('advance',{...lease,frames:await renderPrototypeFrames(need2.data.story)})).data;
 while(done.status==='running')done=(await worker('advance',lease)).data;
 assert.equal(done.status,'complete');assert.ok(seenPrevError?.includes('opacity'),'Manual Retry missed persisted previousError');
 assert.deepEqual(selfHealCalls,[1,2,2,2],'Page 1 was needlessly regenerated or self-correction count exceeded 2');
 console.log('PASS: validation feedback self-correction, persisted previousError across manual retry, and concurrent retry-edit idempotency.');
}finally{globalThis.fetch=realFetch;}

// Older saved books have no studio.scriptPages. A page edit must not turn the
// script into a one-page map or lose later locked sayings on the next edit.
const legacy=await call('create_story_draft',{title:'Legacy book edit',idea:'Keep every unedited page.'});
const legacyBase=await call('save_story_version',{draftId:legacy.id,briefRevision:1,baseVersionId:null,story:{...story,pages:fullPages}});
let legacyDraft=await call('save_story_brief',{draftId:legacy.id,briefRevision:1,brief:{signaturePhrases:{phrases:[{page:4,language:'vi',text:fullPages[3].passages.vi[0]}]}}});
let legacyPage=2;
globalThis.fetch=async(url,options)=>{
 if(String(url).includes('elevenlabs.io'))return new Response(new Uint8Array([1,2,3]));
 const {messages}=JSON.parse(options.body);
 if(messages[0].content.includes('parent’s story edit planner'))return modelAnswer({summary:'Edit one sentence.',tasks:[{page:legacyPage,facets:['text'],instruction:'Update the English opening sentence only.',dependsOn:[]}]});
 const ctx=JSON.parse(messages[1].content),p=structuredClone(ctx.page.passages);p.en[0]='Updated sentence on page '+legacyPage+'.';
 return modelAnswer({summary:'Updated one sentence.',content:{passages:p}});
};
try{
 for(const page of [2,4]){
  legacyPage=page;
  const queued=await api(`drafts/${legacy.id}/jobs`,'POST',{requestId:'legacy-edit-fixture-page-'+page,stage:'edit',page:page-1,versionId:legacyDraft.latest_version,briefRevision:legacyDraft.brief_revision,message:'Update only this English sentence.'});assert.equal(queued.status,202);
  const lease=(await worker('claim')).data;let result;
  do{result=(await worker('advance',lease)).data;}while(result.status==='running');
  assert.equal(result.status,'complete',JSON.stringify(result));
  legacyDraft=(await api('drafts/'+legacy.id)).data;
  assert.equal(Object.keys(legacyDraft.brief.studio.scriptPages).length,4,'Editing a legacy page truncated the script');
  const after=(await api('versions/'+legacyDraft.latest_version)).data;
  for(const index of [0,2])assert.deepEqual(after.story.pages[index],fullPages[index]);
  assert.equal(legacyDraft.brief.studio.scriptPages[3].vi[0],fullPages[3].passages.vi[0]);
 }
 assert.equal(legacyDraft.versions.length,3);assert.equal(legacyDraft.published_version,null);
 console.log('PASS: consecutive legacy-book edits preserve complete scripts, later locked sayings, untouched pages and version history.');
}finally{globalThis.fetch=realFetch;}

// Storyboard revisions include unbuilt pages and scene continuity, preserve the
// playable/published version, and resume saved work without another plan.
const sd=await call('create_story_draft',{title:'Storyboard escape fixture',idea:'Three brothers find shelter.'});
const sv=await call('save_story_version',{draftId:sd.id,briefRevision:1,baseVersionId:null,story:{...story,pages:[fullPages[0]]}});
const originalScripts=Object.fromEntries(fullPages.map((p,i)=>[i,{title:p.title.vi,en:p.passages.en,vi:p.passages.vi}]));
const scene=(result)=>({start:'At the house.',action:'Run to shelter.',target:'Brother at the door.',trigger:'The house falls.',result});
const originalScenes=Object.fromEntries(fullPages.map((_,i)=>[i,scene('Original scene '+i)]));
let sdraft=await call('save_story_brief',{draftId:sd.id,briefRevision:1,brief:{source:'Parent supplied telling',studio:{scriptPages:originalScripts,scenePages:originalScenes,decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'}}},signaturePhrases:{phrases:[{page:1,language:'vi',text:fullPages[0].passages.vi[0]}]}}});
let sPlans=0,sTasks=[],failStory=true;
globalThis.fetch=async(url,options)=>{
 assert.ok(!String(url).includes('elevenlabs.io'),'Storyboard revision generated narration');
 const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content);
 if(messages[0].content.includes('storyboard revision planner')){
  sPlans++;assert.equal(ctx.pages.length,4);assert.equal(ctx.pages[3].illustrated,false);
  return modelAnswer({mode:'pages',summary:'The brothers escape and remain present in later scenes.',adaptation:'All three brothers survive.',visualWorldChanged:false,tasks:[{page:2,facets:['text','scene'],instruction:'Eldest escapes.',dependsOn:[]},{page:4,facets:['text','scene'],instruction:'Both brothers escape.',dependsOn:[]},{page:3,facets:['scene'],instruction:'Show the eldest sheltering.',dependsOn:[2]}]});
 }
 const p=ctx.task.page;sTasks.push(p);if(p===4&&failStory)return new Response('Unavailable',{status:503});
 if(p===3){assert.ok(ctx.dependencies[0].script.en[0].includes('escapes'));return modelAnswer({summary:'The eldest remains present.',scene:scene('Two brothers together.')});}
 const script=structuredClone(originalScripts[p-1]);script.en[0]=p===2?'The eldest escapes to his brother.':'Both brothers escape to the brick house.';script.vi[0]=p===2?'Anh cả chạy sang nhà em.':'Hai anh chạy sang nhà gạch.';
 if(p===2){script.en.push('The door clicks shut behind them.');script.vi.push('Cánh cửa khép lại sau lưng họ.');}
 return modelAnswer({summary:'The pigs escape safely.',script,scene:scene('Safe with their brother.')});
};
try{
 const request={requestId:'storyboard-escape-fixture',stage:'story',page:1,briefRevision:sdraft.brief_revision,message:'The pigs escape instead of being eaten. Keep later scenes consistent.'};
 const queued=await api(`drafts/${sd.id}/jobs`,'POST',request);assert.equal(queued.status,202);
 assert.equal((await api(`drafts/${sd.id}/jobs`,'POST',request)).data.id,request.requestId);
 assert.equal(db.prepare('SELECT count(*) n FROM feedback WHERE id=?').get(request.requestId).n,1);
 let lease=(await worker('claim')).data;await worker('advance',lease);
 let result=(await worker('advance',lease)).data;assert.equal(result.state.retryCount,1);assert.deepEqual(result.state.completedPages,[2]);
 const saved=JSON.parse(db.prepare('SELECT state FROM studio_jobs WHERE id=?').get(lease.id).state);saved.retryAt=0;
 db.prepare('UPDATE studio_jobs SET state=?,lease_until=0 WHERE id=?').run(JSON.stringify(saved),lease.id);failStory=false;lease=(await worker('claim')).data;
 do{result=(await worker('advance',lease)).data;}while(result.status==='running');
 assert.equal(result.status,'complete',JSON.stringify(result));assert.equal(sPlans,1);assert.deepEqual(sTasks,[2,4,4,3]);
 sdraft=(await api('drafts/'+sd.id)).data;
 assert.deepEqual(sdraft.brief.studio.scriptPages[0],originalScripts[0]);assert.deepEqual(sdraft.brief.studio.scriptPages[2],originalScripts[2]);assert.deepEqual(sdraft.brief.studio.scenePages[0],originalScenes[0]);
 assert.equal(sdraft.brief.studio.scenePages[2].result,'Two brothers together.');assert.equal(sdraft.brief.studio.decisions.style.status,'accepted');assert.equal(sdraft.brief.studio.decisions.scenes.status,'needs_review');assert.equal(sdraft.brief.studio.decisions.batches.status,'outdated');
 assert.equal(sdraft.latest_version,sv.versionId);assert.equal(sdraft.versions.length,1);assert.equal(sdraft.published_version,null);assert.deepEqual((await api('versions/'+sv.versionId)).data.story.pages,[fullPages[0]]);
 const revision=sdraft.brief_revision;
 db.prepare("UPDATE studio_jobs SET status='running',state=? WHERE id=?").run(JSON.stringify({...result.state,phase:'storyboard_work'}),lease.id);
 assert.equal((await worker('advance',lease)).data.status,'complete');assert.equal((await api('drafts/'+sd.id)).data.brief_revision,revision);assert.equal(sPlans,1);
 console.log('PASS: scoped bilingual storyboard and downstream scene edits, unbuilt pages, atomic submission, restart reuse, idempotent assembly, no artwork/audio/publication changes.');
}finally{globalThis.fetch=realFetch;}
// Quote conflict asks a durable question without changing text or brief revision.
globalThis.fetch=async()=>modelAnswer({mode:'pages',summary:'Resolve the locked saying.',question:'Keep the exact saying, and soften the surrounding text instead?',tasks:[]});
try{
 await api(`drafts/${sd.id}/jobs`,'POST',{requestId:'storyboard-quote-question',stage:'story',page:0,briefRevision:sdraft.brief_revision,message:'Rewrite the locked saying.'});
 const lease=(await worker('claim')).data,result=(await worker('advance',lease)).data;
 assert.equal(result.status,'complete');assert.equal(result.state.phase,'storyboard_question');
 assert.equal((await api('drafts/'+sd.id)).data.brief_revision,sdraft.brief_revision);
}finally{globalThis.fetch=realFetch;}
// A structural request uses one whole-story worker and moves, never rewrites, quotes.
let structureCalls=0;
globalThis.fetch=async(url,options)=>{
 structureCalls++;const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content);
 if(messages[0].content.includes('storyboard revision planner')){assert.ok(ctx.comment.includes('Question:'));assert.ok(ctx.comment.includes('Parent answer:'));return modelAnswer({mode:'restructure',summary:'Move the opening to the end.',adaptation:'Same telling, reordered.',visualWorldChanged:false,instruction:'Move the first page to the end and preserve sayings.',tasks:[]});}
 const pages=Object.values(sdraft.brief.studio.scriptPages);return modelAnswer({summary:'Reordered pages.',pages:[...pages.slice(1),pages[0]],scenes:[scene('A'),scene('B'),scene('C'),scene('D')],quotePages:[4]});
};
try{
 await api(`drafts/${sd.id}/jobs`,'POST',{requestId:'storyboard-restructure-test',stage:'story',page:0,briefRevision:sdraft.brief_revision,message:'Yes, preserve the saying. Move its page to the end.'});
 const lease=(await worker('claim')).data;await worker('advance',lease);const result=(await worker('advance',lease)).data;assert.equal(result.status,'complete',JSON.stringify(result));assert.equal(structureCalls,2);
 const changed=(await api('drafts/'+sd.id)).data;assert.equal(changed.brief.signaturePhrases.phrases[0].page,4);assert.equal(changed.brief.signaturePhrases.phrases[0].text,fullPages[0].passages.vi[0]);assert.deepEqual(changed.brief.studio.scriptPages[3],originalScripts[0]);assert.equal(changed.latest_version,sv.versionId);
 console.log('PASS: quote conflict pauses without edits, clarification survives, structural worker preserves verbatim quotes and existing versions.');
}finally{globalThis.fetch=realFetch;}

// Fix A: payload ceiling allows richly layered 20-page books while capping individual pages, and batch jobs attach rendered cast + previousPage continuity anchors.
const richPage=structuredClone(fullPages[0]);
const padCmd=' L10 10 L20 20 L30 30 L40 40 L50 50 L60 60 L70 70 L80 80 L90 90 L100 100'.repeat(10);
richPage.art.layers=[{id:'rich-layer',paths:Array.from({length:35},(_,k)=>({d:`M0 ${k}${padCmd} Z`,fill:'#abcdef'}))}];
const twentyPageStory={title:story.title,description:story.description,renderer:'paper-layers',pages:Array.from({length:20},()=>structuredClone(richPage))};
assert.ok(JSON.stringify(twentyPageStory).length>450000);
assert.equal(validateStory(twentyPageStory).pages.length,20);
const oversizedPage=structuredClone(richPage);
oversizedPage.art.layers=Array.from({length:4},()=>({id:'big',paths:Array.from({length:39},()=>({d:`M0 0${padCmd.repeat(2)} Z`,fill:'#123456'}))}));
assert.throws(()=>validateStory({...twentyPageStory,pages:[oversizedPage]}),/Page 1 is too large/);

const contDraft=await call('create_story_draft',{title:'Continuity fixture',idea:'Attach cast and previous page frames.'});
const contScripts=Object.fromEntries(fullPages.slice(0,4).map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}]));
const contInit=await call('save_story_brief',{draftId:contDraft.id,briefRevision:1,brief:{studio:{scriptPages:contScripts,visual:{material:'Cut paper',characters:'Fox',palette:['#abcdef'],prototypeStory:{...story,pages:[story.pages[0]]}},decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'accepted'}}}}});
const contV1=await call('save_story_version',{draftId:contDraft.id,briefRevision:contInit.brief_revision,baseVersionId:null,story:{...story,pages:fullPages.slice(0,2)},notes:'Pages 1-2'});
const contV1Draft=(await api('drafts/'+contDraft.id)).data;
const contBrief=await call('save_story_brief',{draftId:contDraft.id,briefRevision:contV1Draft.brief_revision,brief:{studio:{...contInit.brief.studio,decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},['batch:'+contV1.versionId+':0']:{status:'accepted',at:new Date().toISOString()}}}}});
let contCalls=[];
globalThis.fetch=async(url,options)=>{
 const {messages}=JSON.parse(options.body),content=messages[1].content;
 assert.ok(Array.isArray(content),'Batch worker call did not include rendered continuity frames');
 const ctx=JSON.parse(content[0].text),imgs=content.slice(1).map(c=>c.image_url?.url);
 contCalls.push({page:ctx.request.page,previousPage:ctx.previousPage?.page,labels:ctx.frameLabels,imgs});
 assert.equal(ctx.previousPage?.page,2);
 assert.ok(ctx.frameLabels.some(l=>l.includes('Visual prototype 1')));
 assert.ok(ctx.frameLabels.some(l=>l.includes('Previous completed page 2')));
 assert.equal(imgs.length,2);
 return Response.json({choices:[{message:{content:JSON.stringify({pages:[{...fullPages[ctx.request.page-1],passages:undefined}],summary:'Continuity page '+ctx.request.page})}}]});
};
try{
 const q=await api(`drafts/${contDraft.id}/jobs`,'POST',{requestId:'continuity-worker-fixture-01',stage:'batches',page:2,briefRevision:contBrief.brief_revision});
 assert.equal(q.status,202);
 const controller=new AbortController();
 await runWorker({origin:'https://test',siteToken:'fixture-site-token',workerKey:'worker-fixture',signal:controller.signal,renderFrames:renderPrototypeFrames,
  fetchImpl:async(url,options)=>handleAPI(new Request(url,options),env),
  onEvent:line=>{const ev=JSON.parse(line);if(ev.event==='complete')controller.abort();if(['failed','worker_error'].includes(ev.event))throw Error(line);}
 });
 assert.equal(contCalls.length,2);
 console.log('PASS: 20-page story (>450 KB) validates, per-page cap enforces bounds, and batch worker attaches prototype + previousPage frames.');
}finally{globalThis.fetch=realFetch;}

// Bundle B: playable-batch edit supports editing unbuilt pages, removing a page, inserting an illustrated page, and remapping/dropping quotes.
const structDraft=await call('create_story_draft',{title:'Structural batch edit',idea:'Insert, remove, and edit unbuilt pages directly.'});
const structScripts=Object.fromEntries(fullPages.slice(0,4).map((p,i)=>[i,{title:p.title.vi,vi:p.passages.vi,en:p.passages.en}]));
const structInit=await call('save_story_brief',{draftId:structDraft.id,briefRevision:1,brief:{signaturePhrases:{phrases:[{page:1,language:'vi',text:fullPages[0].passages.vi[0]},{page:4,language:'vi',text:fullPages[3].passages.vi[0]}]},studio:{scriptPages:structScripts,decisions:{story:{status:'accepted'},scenes:{status:'accepted'},style:{status:'accepted'},batches:{status:'outdated'}}}}});
const structV1=await call('save_story_version',{draftId:structDraft.id,briefRevision:structInit.brief_revision,baseVersionId:null,story:{...story,pages:fullPages.slice(0,2)},notes:'Built pages 1-2'});
const structState=(await api('drafts/'+structDraft.id)).data;
globalThis.fetch=async(url,options)=>{
 if(String(url).includes('elevenlabs.io'))return new Response(new Uint8Array([7,8,9]),{headers:{'Content-Type':'audio/mpeg'}});
 const {messages}=JSON.parse(options.body);
 if(messages[0].content.includes('parent’s story edit planner')){
  const ctx=JSON.parse(messages[1].content);assert.equal(ctx.pages.length,4);assert.equal(ctx.pages[3].illustrated,false);
  return modelAnswer({summary:'Remove page 2, insert a new page after page 1, and update unbuilt page 4 while dropping its old quote.',removePages:[2],insertPages:[{afterPage:1,instruction:'Insert an illustrated bridge page.'}],tasks:[{page:4,facets:['text'],instruction:'Update unbuilt page 4 wording and remove its quote.',dependsOn:[]}]});
 }
 if(messages[0].content.includes('unbuilt story page')){
  return modelAnswer({summary:'Updated unbuilt page 4.',content:{title:'Trang 4 mới',passages:{en:['Updated unbuilt ending.'],vi:['Kết truyện mới chưa minh họa.']}},removeQuotes:[fullPages[3].passages.vi[0]]});
 }
 const insertedPage=structuredClone(fullPages[0]);insertedPage.title={en:'Inserted Bridge',vi:'Trang Chèn Mới'};insertedPage.passages={en:['A brand new inserted moment.'],vi:['Một khoảnh khắc mới được thêm vào.']};insertedPage.actions={en:[],vi:[]};
 return modelAnswer({summary:'Inserted illustrated bridge page.',page:insertedPage,scene:{start:'On the bridge.',action:'Cross together.',target:'The lantern.',trigger:'Page opens.',result:'Safe across.'}});
};
try{
 const q=await api(`drafts/${structDraft.id}/jobs`,'POST',{requestId:'bundle-b-structural-edit-01',stage:'edit',page:0,versionId:structV1.versionId,briefRevision:structState.brief_revision,message:'Cut page 2, add a new page after 1, and update unbuilt page 4.'});
 assert.equal(q.status,202,'Edit blocked even though batches was outdated');
 const lease=(await worker('claim')).data;let res;
 do{res=(await worker('advance',lease)).data;}while(res.status==='running');
 assert.equal(res.status,'complete',JSON.stringify(res));
 const updated=(await api('drafts/'+structDraft.id)).data;
 const nextVer=(await api('versions/'+updated.latest_version)).data;
 assert.equal(nextVer.story.pages.length,2);
 assert.equal(nextVer.story.pages[1].title.en,'Inserted Bridge');
 assert.equal(Object.keys(updated.brief.studio.scriptPages).length,4);
 assert.equal(updated.brief.studio.scriptPages[3].en[0],'Updated unbuilt ending.');
 assert.equal(updated.brief.signaturePhrases.phrases.length,1);
 assert.equal(updated.brief.signaturePhrases.phrases[0].page,1);
 console.log('PASS: Bundle B unbuilt-page edit, page removal, illustrated page insertion, quote removal/remapping, and non-blocking outdated edits.');
}finally{globalThis.fetch=realFetch;}
