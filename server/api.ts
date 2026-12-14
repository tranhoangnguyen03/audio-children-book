import {retryEdit,activeJob,backgroundReady,enqueueJob,jobStatus,latestJob,workerAction,workerAdvanceResponse} from './jobs';
import {generateCheckpoint,inspectFrames} from './runtime';
import {modelReady} from './model';
import initialCatalog from '../public/catalog.json';
import {Problem,insist} from './story';
import {assessStory,reviewAdvisories} from './quality';
import {studioAction} from './studio';
import {adminOverview,createInvite,createPasswordReset,revokeInvite,toggleUserDisabled} from './auth';
import {rows,one,currentUser,userOwnsAudio,getDraft,getVersion,createDraft,saveBrief,addFeedback,approve,unpublish,enableShare,revokeShare,getSharedStory,sharedAudioAllowed,storyPackage,audioStatus,draftReadiness,narrate} from './store';
export const json=(value:any,status=200,extra:Record<string,string>={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store',...extra}});
async function serveAudio(env:any,request:Request,file:string,shared=false){
 insist(/^[0-9a-f]{64}\.mp3$/.test(file),'Recording not found.',404);
 let object;
 try{object=await env.BUCKET.get('audio/'+file,{range:request.headers});}
 catch(e:any){if(e?.status===416)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+e.size}});throw e;}
 insist(object,'This recording is not ready yet.',404);
 const headers=new Headers({'Content-Type':'audio/mpeg','Cache-Control':shared?'no-store':'private, no-cache','Accept-Ranges':'bytes','ETag':object.httpEtag});
 const range=object.range;
 const partial=request.headers.has('Range')&&range;
 const length=partial?(range.length??range.suffix??object.size-(range.offset??0)):object.size;
 const offset=partial?(range.offset??object.size-length):0;
 headers.set('Content-Length',String(length));
 if(partial)headers.set('Content-Range',`bytes ${offset}-${offset+length-1}/${object.size}`);
 return new Response(request.method==='HEAD'?null:object.body,{status:partial?206:200,headers});
}
export async function handleAPI(request:Request,env:any){
 try {
  const url=new URL(request.url),path=url.pathname.replace(/^\/api\//,'').split('/');
  if(path[0]==='worker'){
   insist(request.method==='POST'&&request.headers.get('Content-Type')?.includes('application/json'),'JSON request required.',415);
   insist(env.STUDIO_WORKER_KEY&&request.headers.get('Authorization')==='Bearer '+env.STUDIO_WORKER_KEY,'Worker authorization required.',403);
   const input=await request.json();return path[1]==='advance'?await workerAdvanceResponse(env,input):json(await workerAction(env,path[1],input));
  }
  if(request.method!=='GET'&&request.method!=='HEAD'){
   insist(request.headers.get('Content-Type')?.includes('application/json'),'JSON request required.',415);
   insist(request.headers.get('Origin')===url.origin,'Open this action from the parent workspace.',403);
  }
  if(path[0]==='client-error'&&request.method==='POST'){const body:any=await request.json();console.error('studio.client.error',JSON.stringify({requestId:String(body.requestId||'').slice(0,80),phase:String(body.phase||'').slice(0,80),message:String(body.message||'').slice(0,500)}));return json({saved:true});}
  if(path[0]==='runtime-config')return json({ready:modelReady(env),background:backgroundReady(env)});
  if(path[0]==='me'&&request.method==='GET'){const u=currentUser(env);return json(u,200,{'X-Papercraft-User':u.id});}
  if(path[0]==='shared'&&path[1]){
   if(path[2]==='audio'&&path[3]&&['GET','HEAD'].includes(request.method)){
    insist(/^[0-9a-f]{64}\.mp3$/.test(path[3])&&await sharedAudioAllowed(env,path[1],path[3].slice(0,-4)),'Recording not found.',404);
    return await serveAudio(env,request,path[3],true);
   }
   if(!path[2]&&request.method==='GET')return json(await getSharedStory(env,path[1]));
  }
  if(path[0]==='admin'){
   const user=currentUser(env);insist(user.role==='admin','Admin access required.',403);
   if(path[1]==='overview'&&request.method==='GET')return json(await adminOverview(env));
   if(path[1]==='invites'&&!path[2]&&request.method==='POST'){const body:any=await request.json().catch(()=>({}));return json(await createInvite(env,user.id,body),201);}
   if(path[1]==='invites'&&path[2]&&path[3]==='revoke'&&request.method==='POST')return json(await revokeInvite(env,decodeURIComponent(path[2])));
   if(path[1]==='users'&&path[2]&&path[3]==='toggle'&&request.method==='POST')return json(await toggleUserDisabled(env,decodeURIComponent(path[2])));
   if(path[1]==='users'&&path[2]&&path[3]==='reset-link'&&request.method==='POST')return json(await createPasswordReset(env,decodeURIComponent(path[2])));
  }
  if(path[0]==='jobs'&&path[1]&&request.method==='GET')return json(await jobStatus(env,path[1]));
  if(path[0]==='catalog'){
   const userId=currentUser(env).id;
   const published=await rows(env,'SELECT d.id,d.title,v.id AS version_id,v.story FROM drafts d JOIN versions v ON v.id=d.published_version WHERE d.user_id=? ORDER BY d.updated_at DESC',userId);
   return json({...initialCatalog,stories:[...initialCatalog.stories,...published.map((d:any)=>{const s=JSON.parse(d.story);return {id:d.id,status:'published',version:d.version_id,title:s.title,description:s.description,pageCount:s.pages.length,languages:['en','vi'],package:`/api/stories/${d.id}`,cover:{renderer:s.renderer,scene:s.renderer==='little-red'?'/stories/little-red/scene.js':'/paper-layers.js',page:s.pages[0]?{art:s.pages[0].art}:null}};})]},200,{'X-Papercraft-User':userId});
  }
  if(path[0]==='stories'&&path[1]){const d=await one(env,'SELECT published_version FROM drafts WHERE id=? AND user_id=?',path[1],currentUser(env).id);insist(d?.published_version,'Approved story not found.',404);return json(await storyPackage(env,await getVersion(env,d.published_version)));}
  if(path[0]==='versions'&&path[1]){const v=await getVersion(env,path[1]);if(path[2]==='readiness'){const a=await audioStatus(env,v);return json({ready:a.ready,total:a.total,pageCount:v.story.pages.length});}if(path[2]==='story')return json(await storyPackage(env,v));const qualityAdvisories=reviewAdvisories(await assessStory(v.story,{versionId:v.id}),undefined,2);return json({...v,audio:await audioStatus(env,v),...(qualityAdvisories.length?{qualityAdvisories}:{})});}
  if(path[0]==='audio'&&path[1]&&['GET','HEAD'].includes(request.method)){
   insist(/^[0-9a-f]{64}\.mp3$/.test(path[1])&&await userOwnsAudio(env,currentUser(env).id,path[1].slice(0,-4)),'Recording not found.',404);
   return await serveAudio(env,request,path[1],false);
  }
  if(path[0]==='drafts'){
   if(!path[1]){if(request.method==='POST'){const input:any=await request.json();insist(input.kind!=='original','Custom stories are coming later. Choose an established story.');return json(await createDraft(env,input),201);}insist(request.method==='GET','Method not allowed.',405);return json(await rows(env,'SELECT id,title,brief_revision,latest_version,published_version,visibility,share_token,created_at,updated_at FROM drafts WHERE user_id=? ORDER BY updated_at DESC',currentUser(env).id));}
   if(request.method==='GET')return json(path[2]==='jobs'?await latestJob(env,path[1]):path[2]==='readiness'?await draftReadiness(env,path[1]):await getDraft(env,path[1]));
   if(request.method==='DELETE'&&path[2]==='share')return json(await revokeShare(env,path[1]));
   const isBrief=path[2]==='brief';
   insist(isBrief?request.method==='PUT':request.method==='POST','Method not allowed.',405);
   const input:any=await request.json().catch(()=>({}));input.draftId=path[1];
   if(path[2]==='share')return json(await enableShare(env,path[1]));
   if(path[2]==='unshare')return json(await revokeShare(env,path[1]));
   if(path[2]==='retry-edit')return json(await retryEdit(env,input),202);
   if(path[2]==='jobs')return json(await enqueueJob(env,input),202);
   await getDraft(env,input.draftId);
   if(backgroundReady(env))insist(!await activeJob(env,input.draftId),'This story has a background job in progress. Wait for it to finish.',409);
   if(path[2]==='generate')return await generateCheckpoint({...env,usageDraftId:input.draftId},input);
   if(path[2]==='inspect')return json(await inspectFrames({...env,usageDraftId:input.draftId},input));
   if(path[2]==='narrate'){const v=await getVersion(env,input.versionId);insist(v.draft_id===input.draftId,'Version belongs to another story.');return json(await narrate({...env,usageDraftId:input.draftId},{versionId:v.id,count:2}));}
   if(path[2]==='workshop')return json(await studioAction(env,input));
   if(isBrief)return json(await saveBrief(env,input));
   if(path[2]==='feedback')return json(await addFeedback(env,input));
   if(path[2]==='review'){
    insist(request.method==='POST'&&request.headers.get('X-Parent-Review')==='complete-review','Complete the review in the parent workspace.',403);
    const v=await getVersion(env,input.versionId);insist(v.draft_id===input.draftId,'Version belongs to another story.',409);
    const labels={plot:'Story and source sayings',translation:'English and Vietnamese text',visuals:'Illustrations and character actions',interaction:'Reveals, page turns and reader controls',narration:'Listened to English and Vietnamese narration, including changed passages'};
    for(const key of Object.keys(labels))insist(input.checks?.[key]===true,'Confirm each review check before saving.',400);
    const audio=await audioStatus(env,v);insist(audio.missing.length===0,'Finish narration before completing this review.',409);
    const review={reviewer:'parent',summary:'Parent completed the review checklist for this exact version in the workspace. Publication is a separate action.',checks:Object.fromEntries(Object.entries(labels).map(([k,label])=>[k,'Parent confirmed: '+label]))};
    await env.DB.prepare("UPDATE versions SET status='ready',review=? WHERE id=? AND draft_id=?").bind(JSON.stringify(review),v.id,input.draftId).run();
    return json({versionId:v.id,status:'ready'});
   }
   if(path[2]==='approve'){insist(request.headers.get('X-Parent-Review')==='approve-version','Review this version in the parent workspace.',403);return json(await approve(env,input));}
   if(path[2]==='unpublish'){insist(request.headers.get('X-Parent-Review')==='unpublish-version','Remove this version from the parent workspace.',403);return json(await unpublish(env,input));}
  }
  return json({error:'Not found'},404);
 }catch(error){return json({error:error instanceof Problem?error.message:'The request failed. Please try again.'},error instanceof Problem?error.status:500);}
}
