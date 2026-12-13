import {randomBytes} from 'node:crypto';
import {establishedDefaults} from '../public/established.js';
import {Problem,insist,text,validateStory,passages,audioHash,voiceFor,findPhraseStartTime} from './story';
import {recordUsage} from './auth';
const now=()=>new Date().toISOString();
const id=()=>crypto.randomUUID();
export const currentUser=(env:any)=>env?.user||{id:'admin',username:'bamemeo',role:'admin'};
export const isWorker=(env:any)=>env?.isWorker===true;
export const rows=async(env:any,sql:string,...args:any[]) => (await env.DB.prepare(sql).bind(...args).all()).results;
export const one=async(env:any,sql:string,...args:any[]) => env.DB.prepare(sql).bind(...args).first();
export async function getVersion(env:any,versionId:string){const v=await one(env,'SELECT v.*,d.user_id AS draft_owner FROM versions v JOIN drafts d ON d.id=v.draft_id WHERE v.id=?',versionId);insist(v&&(isWorker(env)||v.draft_owner===currentUser(env).id),'Version not found.',404);const {draft_owner,...row}=v;return {...row,story:JSON.parse(row.story),review:row.review?JSON.parse(row.review):null};}
export async function getDraft(env:any,draftId:string){
 const d=await one(env,'SELECT * FROM drafts WHERE id=?',draftId);insist(d&&(isWorker(env)||d.user_id===currentUser(env).id),'Draft not found.',404);
 const versions=await rows(env,'SELECT id,number,brief_revision,notes,status,review,created_at FROM versions WHERE draft_id=? ORDER BY number DESC',draftId);
 return {...d,brief:JSON.parse(d.brief),versions:versions.map((v:any)=>({...v,review:v.review?JSON.parse(v.review):null})),feedback:await rows(env,'SELECT * FROM feedback WHERE draft_id=? ORDER BY created_at',draftId)};
}
export async function createDraft(env:any,input:any){
 const draftId=id(),date=now();const title=text(input.title,'Title',200);const defaults:any=input.kind==='traditional'?establishedDefaults(title):{};const brief={...defaults,idea:text(input.idea||defaults.idea,'Idea'),source:input.source||defaults.source||'',audience:input.audience||'A young child, reading with a parent',tone:input.tone||'Warm and lively',length:input.length||'4–7 pages',languages:['en','vi'],narration:'female',direction:input.direction||defaults.direction||''};

 await env.DB.prepare('INSERT INTO drafts (id,title,brief,user_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').bind(draftId,title,JSON.stringify(brief),currentUser(env).id,date,date).run();return getDraft(env,draftId);
}
async function checkLeaseFailure(env:any,lease:any,conflictMessage:string){
 if(!lease)insist(false,conflictMessage,409);
 const row=await one(env,'SELECT lease_token,lease_until FROM studio_jobs WHERE id=?',lease.id);
 if(!row||row.lease_token!==lease.token||row.lease_until<=Date.now())insist(false,'Worker lease expired.',409);
 insist(false,conflictMessage,409);
}
export async function saveBrief(env:any,input:any){
 const d=await getDraft(env,input.draftId);insist(input.briefRevision===d.brief_revision,'The brief changed. Reload it before saving.',409);
 const brief={...d.brief,...input.brief,languages:['en','vi'],narration:'female'};text(brief.idea,'Idea');
 const title=text(input.title||d.title,'Title',200);
 const lease=env.jobLease;
 const result=lease
  ?await env.DB.prepare('UPDATE drafts SET title=?,brief=?,brief_revision=brief_revision+1,updated_at=? WHERE id=? AND brief_revision=? AND EXISTS (SELECT 1 FROM studio_jobs WHERE id=? AND lease_token=? AND lease_until>?)').bind(title,JSON.stringify(brief),now(),d.id,input.briefRevision,lease.id,lease.token,Date.now()).run()
  :await env.DB.prepare('UPDATE drafts SET title=?,brief=?,brief_revision=brief_revision+1,updated_at=? WHERE id=? AND brief_revision=?').bind(title,JSON.stringify(brief),now(),d.id,input.briefRevision).run();
 if(result.meta.changes!==1)await checkLeaseFailure(env,lease,'The brief changed. Reload before saving.');
 return getDraft(env,d.id);
}
export async function saveVersion(env:any,input:any){
 const d=await getDraft(env,input.draftId);insist((input.baseVersionId||null)===d.latest_version&&input.briefRevision===d.brief_revision,'This draft changed. Read the latest draft before saving a new version.',409);
 const story=validateStory(input.story),versionId=id(),number=(d.versions[0]?.number||0)+1,date=now(),lease=env.jobLease;
 const result=await env.DB.batch([
  lease
   ?env.DB.prepare('INSERT INTO versions (id,draft_id,number,brief_revision,story,notes,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM drafts WHERE id=? AND latest_version IS ? AND brief_revision=?) AND EXISTS (SELECT 1 FROM studio_jobs WHERE id=? AND lease_token=? AND lease_until>?)').bind(versionId,d.id,number,d.brief_revision,JSON.stringify(story),text(input.notes||'First draft','Version notes',4000),date,d.id,d.latest_version,d.brief_revision,lease.id,lease.token,Date.now())
   :env.DB.prepare('INSERT INTO versions (id,draft_id,number,brief_revision,story,notes,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM drafts WHERE id=? AND latest_version IS ? AND brief_revision=?)').bind(versionId,d.id,number,d.brief_revision,JSON.stringify(story),text(input.notes||'First draft','Version notes',4000),date,d.id,d.latest_version,d.brief_revision),
  env.DB.prepare('UPDATE drafts SET latest_version=?,updated_at=? WHERE id=? AND EXISTS (SELECT 1 FROM versions WHERE id=?)').bind(versionId,date,d.id,versionId)
 ]);
 if(result[0].meta.changes!==1)await checkLeaseFailure(env,lease,'A newer version arrived. Read the draft again.');
 await recordUsage(env,{userId:d.user_id||currentUser(env).id,draftId:d.id,jobId:env.usageJobId||null,kind:'version',units:1});
 return {draftId:d.id,versionId,number,previewPath:`/reader.html?preview=${versionId}`,message:'Saved as an unpublished version. Generate narration, inspect the preview, then record the review.'};
}
export async function audioStatus(env:any,v:any){
 const parts=await passages(v.story);const stored=new Set((await rows(env,'SELECT hash FROM narration')).map((r:any)=>r.hash));return {parts,total:parts.length,ready:parts.filter(p=>stored.has(p.hash)).length,missing:parts.filter(p=>!stored.has(p.hash))};
}
export async function draftReadiness(env:any,draftId:string){
 const d=await one(env,'SELECT id,user_id FROM drafts WHERE id=?',draftId);insist(d&&(isWorker(env)||d.user_id===currentUser(env).id),'Draft not found.',404);
 const [versions,narration]=await Promise.all([rows(env,'SELECT id,story FROM versions WHERE draft_id=? ORDER BY number DESC',draftId),rows(env,'SELECT hash FROM narration')]);
 const stored=new Set(narration.map((r:any)=>r.hash));const cache=new Map<string,string>();const result:Record<string,{ready:number;total:number;pageCount:number}>={};
 for(const v of versions as any[]){
  const story=JSON.parse(v.story);let ready=0,total=0;
  for(let page=0;page<story.pages.length;page++)for(const language of ['en','vi']){
   const delivery=story.pages[page].narrationDelivery?.[language]||'warm';const voice=voiceFor(story.narration,language);
   for(const value of story.pages[page].passages[language]){
    total++;const key=`${voice.voiceId}\0${voice.model}\0${language}\0${delivery}\0${value}`;let hash=cache.get(key);
    if(!hash){hash=await audioHash(language,value,delivery,story.narration);cache.set(key,hash);}
    if(stored.has(hash))ready++;
   }
  }
  result[v.id]={ready,total,pageCount:story.pages.length};
 }
 return result;
}
export async function narrate(env:any,input:any){
 const v=await getVersion(env,input.versionId);insist(['building','changes_requested'].includes(v.status),'Narration is already finalized for this version.',409);
 const keys=[env.ELEVENLABS_API_KEY,env.ELEVENLABS_API_KEY_2].map(k=>String(k||'').trim()).filter(Boolean);
 insist(keys.length,'Narration is not configured.',503);
 const state=await audioStatus(env,v);const count=Math.min(2,Math.max(1,input.count||2));
 // One request per unique uncached passage, even when it appears on several pages.
 const missing=[...new Map(state.missing.filter(part=>!input.hashes||input.hashes.includes(part.hash)).map(part=>[part.hash,part])).values()].slice(0,count);
 const alignments=new Map<string,any>();
 const results=await Promise.allSettled(missing.map(async part=>{
  const voice=voiceFor(v.story.narration,part.language);
  const url=`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.voiceId)}/with-timestamps?output_format=mp3_44100_128`;
  const payload=JSON.stringify({text:({warm:'[warmly] ',calm:'[calmly] ',cheerful:'[cheerfully] '}[part.delivery as string]||'[warmly] ')+part.text,model_id:voice.model,language_code:part.language});
  let response:Response|null=null;
  for(const [i,key] of keys.entries()){
   response=await fetch(url,{method:'POST',headers:{'xi-api-key':key,'Content-Type':'application/json'},body:payload});
   if(response.ok)break;
   await response.body?.cancel().catch(()=>{});
   const retryable=[401,402,403,429].includes(response.status)||response.status>=500;
   if(i<keys.length-1&&retryable)continue;
   break;
  }
  if(!response?.ok)throw new Problem(502,`Narration provider returned ${response?.status||502}. Completed recordings are saved; retry after resolving the provider error.`);
  const ct=(response.headers.get('content-type')||'').toLowerCase();
  let bytes:ArrayBuffer|Uint8Array;
  let align:any=null;
  if(ct.includes('application/json')){
   const data:any=await response.json();
   insist(typeof data?.audio_base64==='string'&&data.audio_base64.length>0,'Narration provider returned an empty audio payload.',502);
   bytes=Buffer.from(data.audio_base64,'base64');
   align=data.alignment||data.normalized_alignment||null;
  }else{
   bytes=await response.arrayBuffer();
  }
  await env.BUCKET.put('audio/'+part.hash+'.mp3',bytes,{httpMetadata:{contentType:'audio/mpeg'}});
  if(align&&Array.isArray(align.characters)&&Array.isArray(align.character_start_times_seconds)){
   alignments.set(part.hash,align);
   await env.BUCKET.put('audio/'+part.hash+'.align.json',JSON.stringify(align),{httpMetadata:{contentType:'application/json'}});
  }
  await env.DB.prepare('INSERT OR IGNORE INTO narration (hash,created_at) VALUES (?,?)').bind(part.hash,now()).run();
  await recordUsage(env,{userId:env.usageUserId||currentUser(env).id,draftId:v.draft_id,jobId:env.usageJobId||null,kind:'tts',model:voice.model,outputChars:part.text.length,units:1});
 }));
 // Auto-populate declarative page.cues from ElevenLabs alignment timestamps when available ($0 extra TTS calls).
 try{
  const partByKey=new Map(state.parts.map((p:any)=>[`${p.page}:${p.beat}:${p.language}`,p]));
  let cuesChanged=false;
  const nextStory=structuredClone(v.story);
  for(let pageIdx=0;pageIdx<nextStory.pages.length;pageIdx++){
   const pageCues=nextStory.pages[pageIdx].cues;
   if(!pageCues||typeof pageCues!=='object')continue;
   for(const cue of Object.values<any>(pageCues)){
    if(!cue?.phrase||typeof cue.phrase!=='object')continue;
    const beat=Number.isInteger(cue.beat)?cue.beat:0;
    for(const lang of ['en','vi']){
     const phrase=cue.phrase[lang];
     if(typeof phrase!=='string'||!phrase.trim())continue;
     const part=partByKey.get(`${pageIdx}:${beat}:${lang}`);
     if(!part)continue;
     if(cue.clipHash?.[lang]===part.hash&&cue.verified?.[lang]===true)continue;
     let align=alignments.get(part.hash);
     if(!align&&typeof env.BUCKET?.get==='function'){
      try{const obj=await env.BUCKET.get('audio/'+part.hash+'.align.json');if(obj)align=JSON.parse(await obj.text());}catch{}
     }
     if(!align)continue;
     const t=findPhraseStartTime(align,phrase);
     if(t!=null){
      cue.at={...(cue.at||{}),[lang]:t};
      cue.clipHash={...(cue.clipHash||{}),[lang]:part.hash};
      cue.verified={...(cue.verified||{}),[lang]:true};
      cuesChanged=true;
     }
    }
   }
  }
  if(cuesChanged){
   const validated=validateStory(nextStory);
   await env.DB.prepare("UPDATE versions SET story=? WHERE id=? AND status IN ('building','changes_requested')").bind(JSON.stringify(validated),v.id).run();
  }
 }catch{}
 // Preserve the successful recording before reporting a failed sibling request.
 const failed=results.find(r=>r.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
 const after=await audioStatus(env,v);return {versionId:v.id,ready:after.ready,total:after.total,remaining:after.missing.length,previewPath:`/reader.html?preview=${v.id}`};
}
export async function recordReview(env:any,input:any){
 const v=await getVersion(env,input.versionId),d=await getDraft(env,v.draft_id);insist(v.status==='building','This review is already recorded. Create a new version to make changes.',409);
 insist(d.latest_version===v.id&&d.brief_revision===v.brief_revision,'Review the latest version for the current brief.',409);
 const state=await audioStatus(env,v);insist(state.missing.length===0,`${state.missing.length} narration recordings are still missing.`,409);
 const review={summary:text(input.summary,'Review summary',5000),checks:input.checks,reviewer:input.reviewer==='parent'?'parent':'agent'};
 for(const key of ['plot','translation','visuals','interaction','narration'])text(review.checks?.[key],`${key} review evidence`,5000);
 const result=await env.DB.prepare("UPDATE versions SET status='ready',review=? WHERE id=? AND status='building' AND EXISTS (SELECT 1 FROM drafts WHERE id=? AND latest_version=? AND brief_revision=?)").bind(JSON.stringify(review),v.id,d.id,v.id,v.brief_revision).run();insist(result.meta.changes===1,'The draft changed during review.',409);
 return {versionId:v.id,status:'ready',reviewPath:`/studio.html?draft=${d.id}`,message:'Ready for parent review. It is not on the child bookshelf.'};
}
export async function addFeedback(env:any,input:any){
 const d=await getDraft(env,input.draftId);const versionId=input.versionId||null;if(versionId){const v=await getVersion(env,versionId);insist(v.draft_id===d.id,'Version belongs to another story.');}
 const content=text(input.text,'Feedback',12000),date=now();
 const ops=[env.DB.prepare('INSERT INTO feedback (id,draft_id,version_id,text,created_at) VALUES (?,?,?,?,?)').bind(id(),d.id,versionId,content,date),env.DB.prepare('UPDATE drafts SET updated_at=? WHERE id=?').bind(date,d.id)];
 if(versionId)ops.push(env.DB.prepare("UPDATE versions SET status='changes_requested' WHERE id=?").bind(versionId));await env.DB.batch(ops);return getDraft(env,d.id);
}
export async function approve(env:any,input:any){
 const d=await getDraft(env,input.draftId);
 const result=await env.DB.prepare("UPDATE drafts SET published_version=?,updated_at=? WHERE id=? AND EXISTS (SELECT 1 FROM versions v WHERE v.id=? AND v.draft_id=drafts.id AND v.status='ready')").bind(input.versionId,now(),d.id,input.versionId).run();
 insist(result.meta.changes===1,'Complete the review for this version before adding it to the library.',409);return {publishedVersion:input.versionId,libraryPath:'/index.html'};
}
export async function unpublish(env:any,input:any){
 const d=await getDraft(env,input.draftId);
 const result=await env.DB.prepare('UPDATE drafts SET published_version=NULL,updated_at=? WHERE id=? AND published_version IS NOT NULL').bind(now(),d.id).run();
 insist(result.meta.changes===1,'This story is not currently on the bookshelf.',409);return {publishedVersion:null,libraryPath:'/index.html'};
}
export async function enableShare(env:any,draftId:string){
 const d=await getDraft(env,draftId);
 insist(d.published_version,'Publish a version before sharing this book.',409);
 const shareToken=d.share_token||randomBytes(18).toString('base64url');
 const visibility=d.visibility==='public'?'public':'unlisted';
 await env.DB.prepare('UPDATE drafts SET visibility=?,share_token=?,updated_at=? WHERE id=?').bind(visibility,shareToken,now(),d.id).run();
 return {visibility,shareToken,sharePath:`/reader.html?share=${shareToken}`};
}
export async function revokeShare(env:any,draftId:string){
 const d=await getDraft(env,draftId);
 await env.DB.prepare("UPDATE drafts SET visibility='private',share_token=NULL,updated_at=? WHERE id=?").bind(now(),d.id).run();
 return {visibility:'private',shareToken:null};
}
export async function getSharedStory(env:any,token:string){
 const clean=String(token||'').trim();insist(clean,'Shared story not found.',404);
 const d=await one(env,"SELECT id,published_version FROM drafts WHERE share_token=? AND visibility IN ('unlisted','public') AND published_version IS NOT NULL",clean);
 insist(d,'Shared story not found.',404);
 const v=await one(env,'SELECT * FROM versions WHERE id=?',d.published_version);insist(v,'Shared story not found.',404);
 const story=JSON.parse(v.story);const parts=await passages(story);const audioFiles:any={};
 for(const p of parts)audioFiles[`${p.language}-${p.page}-${p.beat}`]=`/api/shared/${encodeURIComponent(clean)}/audio/${p.hash}.mp3`;
 return {...story,id:v.draft_id,version:v.id,versionNumber:v.number,scene:story.renderer==='little-red'?'/stories/little-red/scene.js':'/paper-layers.js',audio:'/',audioFiles};
}
export async function sharedAudioAllowed(env:any,token:string,hash:string){
 const clean=String(token||'').trim();if(!clean||!/^[0-9a-f]{64}$/.test(hash))return false;
 const d=await one(env,"SELECT published_version FROM drafts WHERE share_token=? AND visibility IN ('unlisted','public') AND published_version IS NOT NULL",clean);
 if(!d)return false;
 const v=await one(env,'SELECT story FROM versions WHERE id=?',d.published_version);if(!v)return false;
 return (await passages(JSON.parse(v.story))).some((p:any)=>p.hash===hash);
}
const versionHashes=new Map<string,Set<string>>();
export async function userOwnsAudio(env:any,userId:string,hash:string){
 if(!/^[0-9a-f]{64}$/.test(hash))return false;
 const versions=await rows(env,'SELECT v.id,v.story FROM versions v JOIN drafts d ON d.id=v.draft_id WHERE d.user_id=?',userId);
 for(const v of versions as any[]){
  let set=versionHashes.get(v.id);
  if(!set){
   set=new Set((await passages(JSON.parse(v.story))).map((p:any)=>p.hash));
   versionHashes.set(v.id,set);
  }
  if(set.has(hash))return true;
 }
 return false;
}
export async function storyPackage(env:any,v:any){
 const parts=await passages(v.story);const audioFiles:any={};for(const p of parts)audioFiles[`${p.language}-${p.page}-${p.beat}`]=`/api/audio/${p.hash}.mp3`;
 return {...v.story,id:v.draft_id,version:v.id,versionNumber:v.number,scene:v.story.renderer==='little-red'?'/stories/little-red/scene.js':'/paper-layers.js',audio:'/',audioFiles};
}
