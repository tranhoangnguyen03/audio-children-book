import {advanceStoryRevision} from './story-revisions';
import {advanceEdit} from './edits';
import {insist,Problem,validateStory} from './story';
import {one,getDraft,getVersion,audioStatus,narrate} from './store';
import {ModelError} from './model';
import {generateCheckpoint,inspectFrames,scriptsFor} from './runtime';
const now=()=>new Date().toISOString();
export const backgroundReady=(env:any)=>env.STUDIO_BACKGROUND_JOBS==='true'&&!!env.STUDIO_WORKER_KEY;
const decode=(row:any)=>row?{...row,request:JSON.parse(row.request),state:JSON.parse(row.state)}:null;
export const activeJob=async(env:any,draftId:string)=>decode(await one(env,"SELECT * FROM studio_jobs WHERE draft_id=? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1",draftId));
export async function jobStatus(env:any,id:string){const j=decode(await one(env,'SELECT * FROM studio_jobs WHERE id=?',id));insist(j,'Job not found.',404);const d=await getDraft(env,j.draft_id);return {id:j.id,draftId:j.draft_id,status:j.status,state:{...j.state,frames:undefined,outputs:undefined,completedPages:Object.keys(j.state.outputs||{}).map(Number)},error:j.error,stage:j.request.stage,page:j.request.page,startedAt:j.created_at,updatedAt:j.updated_at,progress:d.brief.runtime?.id===j.id+':'+j.state.round?d.brief.runtime.progress:null};}
export async function latestJob(env:any,draftId:string){await getDraft(env,draftId);const j=await one(env,"SELECT id FROM studio_jobs WHERE draft_id=? ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END, created_at DESC LIMIT 1",draftId);return j?jobStatus(env,j.id):null;}
export async function enqueueJob(env:any,input:any){
 insist(backgroundReady(env),'The background worker is not enabled yet.',503);
 const d=await getDraft(env,input.draftId);
 const existing=await activeJob(env,input.draftId);if(existing){if(input.stage==='edit'||(input.stage==='story'||input.stage==='scenes')&&input.message?.trim())insist(existing.id===input.requestId,'Another request is already running. Your new comment has not been submitted.',409);return jobStatus(env,existing.id);}
 const previous=await one(env,'SELECT id,draft_id FROM studio_jobs WHERE id=?',input.requestId);
 if(previous){insist(previous.draft_id===input.draftId,'Job belongs to another story.',409);return jobStatus(env,previous.id);}
 insist(d.brief_revision===input.briefRevision,'Refresh before preparing this checkpoint.',409);
 insist(['story','scenes','style','batches','narration','edit'].includes(input.stage),'Choose a creative checkpoint.');
 insist(typeof input.requestId==='string'&&/^[a-zA-Z0-9-]{16,80}$/.test(input.requestId),'Invalid job request.');
 if(input.stage==='narration'){const v=await getVersion(env,input.versionId);insist(v.draft_id===d.id,'Version belongs to another story.',409);}
 if(input.stage==='batches'&&input.reuse&&input.versionId){const v=await getVersion(env,input.versionId);insist(v.draft_id===d.id,'Version belongs to another story.',409);}
 if(input.stage==='edit'){
  insist(typeof input.message==='string'&&input.message.trim().length>0&&input.message.length<=4000,'Describe the change in up to 4000 characters.');
  const v=await getVersion(env,input.versionId);insist(v.draft_id===d.id&&v.id===d.latest_version,'Edit the latest saved version.',409);
  insist(v.story.renderer==='paper-layers','This renderer does not support layer edits.');
  input={draftId:d.id,requestId:input.requestId,briefRevision:d.brief_revision,stage:'edit',page:input.page||0,contextPage:input.contextPage??input.page??0,versionId:v.id,message:input.message.trim()};
 }
 const base=d.latest_version?await getVersion(env,d.latest_version):null;
 const storyboard=(input.stage==='story'||input.stage==='scenes')&&typeof input.message==='string'&&!!input.message.trim()&&scriptsFor(d,base).length>0&&(input.stage==='story'||Object.keys(d.brief.studio?.scenePages||{}).length>0);
 if(storyboard){
  insist(input.message.length<=4000,'Describe the change in up to 4000 characters.');
  const last=decode(await one(env,'SELECT * FROM studio_jobs WHERE draft_id=? ORDER BY created_at DESC LIMIT 1',d.id));
  let message=input.message.trim();
  if(last?.state.phase==='storyboard_question'&&last.request.briefRevision===d.brief_revision)message=last.state.message+'\nQuestion: '+last.state.plan.question+'\nParent answer: '+message;
  input={draftId:d.id,requestId:input.requestId,briefRevision:d.brief_revision,stage:input.stage,page:input.page||0,versionId:d.latest_version,storyRevision:true,message};
 }else delete input.storyRevision;
 const state={storyRevision:storyboard,phase:storyboard?'storyboard_plan':input.stage==='edit'?'edit_plan':input.stage==='narration'||input.reuse&&input.stage==='batches'?'narration':input.reuse&&input.stage==='style'?'inspect':'generate',round:0,versionId:input.versionId||null,message:input.message||'',frames:input.frames||null};
 const date=now();const insert=env.DB.prepare("INSERT INTO studio_jobs (id,draft_id,request,state,status,created_at,updated_at) SELECT ?,?,?,?,'queued',?,? WHERE NOT EXISTS (SELECT 1 FROM studio_jobs WHERE draft_id=? AND status IN ('queued','running'))").bind(input.requestId,d.id,JSON.stringify(input),JSON.stringify(state),date,date,d.id);
 if(input.stage==='edit'||storyboard)await env.DB.batch([insert,env.DB.prepare('INSERT INTO feedback (id,draft_id,version_id,text,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM studio_jobs WHERE id=?)').bind(input.requestId,d.id,input.versionId||null,(storyboard?'['+input.stage+'] ':'[edit] ')+input.message,date,input.requestId)]);
 else await insert.run();
 console.info('studio.job.queued',JSON.stringify({jobId:input.requestId,stage:input.stage,draftId:d.id}));
 const queued=await activeJob(env,d.id);insist(queued,'Could not queue this job. Retry.',409);if(input.stage==='edit'||storyboard)insist(queued.id===input.requestId,'Another request started first. Your new comment has not been submitted.',409);return jobStatus(env,queued.id);
}
export async function workerAction(env:any,action:string,input:any){
 if(action==='claim'){
  const row=await one(env,"SELECT id FROM studio_jobs WHERE status='queued' OR (status='running' AND lease_until<?) ORDER BY created_at LIMIT 1",Date.now());if(!row)return null;
  const token=crypto.randomUUID(),result=await env.DB.prepare("UPDATE studio_jobs SET status='running',lease_token=?,lease_until=?,updated_at=? WHERE id=? AND (status='queued' OR (status='running' AND lease_until<?))").bind(token,Date.now()+90000,now(),row.id,Date.now()).run();
  return result.meta.changes===1?{id:row.id,token}:null;
 }
 const j=decode(await one(env,'SELECT * FROM studio_jobs WHERE id=?',input.id));insist(j&&j.status==='running'&&j.lease_token===input.token&&j.lease_until>Date.now(),'Worker lease expired.',409);
 if(action==='heartbeat'){await env.DB.prepare("UPDATE studio_jobs SET lease_until=?,updated_at=? WHERE id=? AND lease_token=? AND status='running'").bind(Date.now()+90000,now(),j.id,input.token).run();return {ok:true};}
 insist(action==='advance','Unknown worker action.',404);
 const state=j.state,request=j.request,runId=j.id+':'+state.round;
 const save=async(status='running',error:string|null=null)=>{
  const result=await env.DB.prepare('UPDATE studio_jobs SET state=?,status=?,error=?,updated_at=? WHERE id=? AND lease_token=? AND lease_until>?').bind(JSON.stringify(state),status,error,now(),j.id,input.token,Date.now()).run();insist(result.meta.changes===1,'Worker lease expired.',409);return jobStatus(env,j.id);
 };
 if(state.retryAt&&Date.now()<state.retryAt)return {waiting:true};
 delete state.retryAt;
 const ownerRow=await one(env,'SELECT user_id FROM drafts WHERE id=?',j.draft_id);
 const wEnv={...env,isWorker:true,usageUserId:ownerRow?.user_id||'admin',usageDraftId:j.draft_id,usageJobId:j.id,jobLease:{id:j.id,token:input.token}};
 try{
  let d=await getDraft(wEnv,j.draft_id);
  if(state.phase.startsWith('storyboard_'))return await advanceStoryRevision(wEnv,j,save);
  if(state.phase.startsWith('edit_'))return await advanceEdit(wEnv,j,input,save);
  if(state.phase==='generate'){
   const prior=d.brief.runtime;
   // A worker restart may follow a successful save whose HTTP response was lost.
   if(!(prior?.id===runId&&['complete','needs_input'].includes(prior.status))){
    if(prior?.status==='running'&&Date.now()-Date.parse(prior.updatedAt||prior.startedAt)<330000)return {waiting:true};
    let referenceFrames:any[]|undefined;
    if(request.stage==='batches'&&!state.frames){
     const isRebuild=d.brief.studio?.decisions?.batches?.status==='outdated';
     const protoVisual=d.brief.studio?.visual?.prototypeStory;
     const protoPages=protoVisual?.renderer==='paper-layers'?(protoVisual.pages||[]):[];
     const prevVersion=!isRebuild&&request.page>0&&d.latest_version?await getVersion(wEnv,d.latest_version):null;
     const prevPage=prevVersion?.story?.renderer==='paper-layers'&&prevVersion.story.pages?.[request.page-1]?prevVersion.story.pages[request.page-1]:null;
     const refPages=[...protoPages,...(prevPage?[prevPage]:[])];
     if(refPages.length){
      const refAssets={...(protoVisual?.assets||{}),...(prevVersion?.story?.assets||{})};
      const refStory=validateStory({title:{en:d.title,vi:d.title},description:{en:'Visual continuity references',vi:'Visual continuity references'},renderer:'paper-layers',...(Object.keys(refAssets).length?{assets:refAssets}:{}),pages:refPages});
      if(!input.frames)return {needsFrames:true,story:refStory};
      referenceFrames=[];
      for(let i=0;i<refPages.length;i++){
       const matching=input.frames.filter((f:any)=>typeof f.label==='string'&&f.label.startsWith('Page '+(i+1)+','));
       const picked=matching[matching.length-1];
       if(picked)referenceFrames.push({label:i<protoPages.length?'Visual prototype '+(i+1)+' (cast and style reference)':'Previous completed page '+request.page+' (continuity reference)',image:picked.image});
      }
     }
    }
    const response=await generateCheckpoint(wEnv,{...request,draftId:j.draft_id,briefRevision:prior?.id===runId?d.brief_revision:state.round===0?request.briefRevision:d.brief_revision,message:state.message,frames:state.frames||undefined,referenceFrames,resume:prior?.id===runId||request.resume===true,backgroundJobId:runId});
    const reader=response.body!.getReader(),decoder=new TextDecoder();let buffer='',failure:any=null;
    const consume=(line:string)=>{if(!line.trim())return;const event=JSON.parse(line);if(event.type==='error')failure=event;};
    while(true){const r=await reader.read();if(r.done)break;buffer+=decoder.decode(r.value,{stream:true});let end;while((end=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,end));buffer=buffer.slice(end+1);}}if(buffer.trim())consume(buffer);
    if(failure)throw new ModelError(failure.errorCode,failure.message,0,0,failure.providerStatus);d=await getDraft(wEnv,j.draft_id);
   }
   if(d.brief.runtime?.status==='needs_input')return save('complete');
   state.versionId=d.latest_version;
   state.phase=request.stage==='batches'?'narration':request.stage==='style'?'inspect':'done';
  }
  if(state.phase==='inspect'){
   const visual=d.brief.studio?.visual;
   if(visual?.qa?.jobId!==runId&&!(request.reuse&&state.round===0&&visual?.qa?.status==='passed')){
    const proto=validateStory(visual?.prototypeStory);
    insist(proto.renderer==='paper-layers','Style inspection requires paper-layers prototypes.',400);
    if(!input.frames)return {needsFrames:true,story:proto};
    d=await inspectFrames(wEnv,{draftId:d.id,briefRevision:d.brief_revision,stage:'style',frames:input.frames,backgroundJobId:runId});
   }
   const qa=d.brief.studio.visual.qa;
   if(qa.status==='passed'||state.round>=2){state.phase='done';}
   else{state.round++;state.phase='generate';state.message='Correct these issues from the rendered illustration review without changing approved narration: '+qa.issues.join('; ');state.frames=input.frames;}
  }
  if(state.phase==='narration'){
   const v=await getVersion(wEnv,state.versionId);insist(v.draft_id===j.draft_id,'Version belongs to another story.',409);
   const audio=await audioStatus(wEnv,v);
   const relevant=request.stage==='edit'?audio.parts.filter((p:any)=>(state.audioHashes||[]).includes(p.hash)):audio.parts;
   const missing=new Set(audio.missing.map((p:any)=>p.hash));
   state.audio={ready:relevant.filter((p:any)=>!missing.has(p.hash)).length,total:relevant.length};
   if(state.audio.ready<state.audio.total){await narrate(wEnv,{versionId:v.id,count:2,...(request.stage==='edit'?{hashes:state.audioHashes}:{})});const after=await audioStatus(wEnv,v),missingAfter=new Set(after.missing.map((p:any)=>p.hash));state.audio.ready=relevant.filter((p:any)=>!missingAfter.has(p.hash)).length;}
   state.label='Saving changed narration · '+state.audio.ready+' of '+state.audio.total+' recordings';
   if(state.audio.ready===state.audio.total){state.phase='done';state.label='Ready for your review';}
  }
  delete state.retryCount;delete state.retryMessage;
  return save(state.phase==='done'?'complete':'running');
 }catch(e){
  if(e instanceof Problem&&e.message==='Worker lease expired.')throw e;
  const transient=e instanceof ModelError&&(['model_timeout','connection_lost','provider_stream'].includes(e.code)||(e.code==='provider_http'&&[408,429,500,502,503,504].includes(e.providerStatus||0)));
  if(transient&&(state.retryCount||0)<3){
   state.retryCount=(state.retryCount||0)+1;state.retryAt=Date.now()+[10000,30000,60000][state.retryCount-1];
   state.retryMessage='Temporary story service error. Retrying automatically ('+state.retryCount+'/3). Completed work is saved.';
   return save();
  }
  delete state.retryMessage;
  const message=e instanceof Error?e.message:'Background preparation failed. Saved work is kept.';
  console.error('studio.job.failed',JSON.stringify({jobId:j.id,stage:request.stage,phase:state.phase,error:message}));
  return save('failed',message);
 }
}

// Keep the server-to-worker request active during a long provider call. This
// connection belongs to the service process, never to the parent's browser.
export async function workerAdvanceResponse(env:any,input:any){
 const lease=await one(env,'SELECT status,lease_token,lease_until FROM studio_jobs WHERE id=?',input.id);
 insist(lease?.status==='running'&&lease.lease_token===input.token&&lease.lease_until>Date.now(),'Worker lease expired.',409);
 const encoder=new TextEncoder();
 return new Response(new ReadableStream({start(controller){
  const send=(event:any)=>{try{controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));}catch{}};
  send({type:'heartbeat'});const timer=setInterval(()=>send({type:'heartbeat'}),5000);
  workerAction(env,'advance',input).then(result=>send({type:'done',result})).catch(error=>send({type:'error',message:error.message,status:error instanceof Problem?error.status:500})).finally(()=>{clearInterval(timer);try{controller.close();}catch{}});
 }}),{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-store'}});
}

export async function retryEdit(env:any,input:any){
 insist(backgroundReady(env),'The background worker is not enabled yet.',503);
 const d=await getDraft(env,input.draftId);
 const j=decode(await one(env,'SELECT * FROM studio_jobs WHERE id=?',input.jobId));
 insist(j&&j.draft_id===input.draftId&&(j.request.stage==='edit'||j.request.storyRevision),'Revision job not found.',404);
 if(['queued','running'].includes(j.status))return jobStatus(env,j.id);
 insist(j.status==='failed','Only a stopped edit can be retried.');
 if(j.request.storyRevision)insist(d.brief_revision===j.request.briefRevision||d.brief.storyRevision?.jobId===j.id,'The storyboard changed. Submit a new revision.',409);else insist(j.state.versionId===j.id||d.brief_revision===j.request.briefRevision,'Draft changed since this edit started. Submit a new edit.',409);insist(d.latest_version===(j.state.versionId===j.id?j.id:j.request.versionId),'A newer version exists. Submit a new edit.',409);
 delete j.state.retryAt;delete j.state.retryMessage;j.state.retryCount=0;
 const result=await env.DB.prepare("UPDATE studio_jobs SET state=?,status='queued',error=NULL,lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND status='failed' AND NOT EXISTS (SELECT 1 FROM studio_jobs WHERE draft_id=? AND status IN ('queued','running'))").bind(JSON.stringify(j.state),now(),j.id,j.draft_id).run();
 if(result.meta.changes!==1){const fresh=await one(env,'SELECT status FROM studio_jobs WHERE id=?',j.id);if(fresh&&['queued','running'].includes(fresh.status))return jobStatus(env,j.id);insist(false,'Another job is already running.',409);}
 return jobStatus(env,j.id);
}
