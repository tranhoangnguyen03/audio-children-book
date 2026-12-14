import {batchPlan} from '../public/batches.js';
import {insist,text,Problem,validateStory} from './story';
import {getDraft,getVersion,saveBrief,saveVersion} from './store';
import {modelJSON,modelReady,ModelError} from './model';
import {systemPrompt,stageFormats,paperFormat,batchRevisionFormat} from './runtime-prompts';
import {assessStory,scopedKnownIssues} from './quality';
const active=(b:any)=>b.runtime?.status==='running'&&Date.now()-Date.parse(b.runtime.updatedAt||b.runtime.startedAt)<330000;
export function scriptsFor(d:any,v:any){const own=d.brief.studio?.scriptPages;if(own&&Object.keys(own).length)return Object.keys(own).sort((a,b)=>Number(a)-Number(b)).map(k=>own[k]);if(v)return v.story.pages.map((p:any)=>({title:p.title.vi,vi:p.passages.vi,en:p.passages.en}));return (d.brief.scriptStoryboard?.pages||[]).map((p:any)=>({title:p.title,vi:[p.vi],en:[p.en]}));}

function validateFrames(frames:any){insist(Array.isArray(frames)&&frames.length>0&&frames.length<=36,'Supply rendered inspection frames.');for(const f of frames)insist(typeof f.label==='string'&&f.label.length<200&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f.image)&&f.image.length<500000,'Invalid inspection frame.');return frames;}
const accepted=(b:any,s:string)=>b.studio?.decisions?.[s]?.status==='accepted'||(!b.studio?.decisions?.[s]&&(s==='story'||s==='scenes'?b.checkpoints?.storyboard?.status==='accepted':b.checkpoints?.visualStyle?.status==='accepted'));
export function checkQuotes(phrases:any[],pages:any[]){for(const q of phrases){const p=pages[q.page-1],language=q.language||'vi';insist(p&&p[language]?.join('\n').includes(q.text),'The proposal changed a locked source saying. It was not saved.',502);}}
function scriptPages(pages:any){insist(Array.isArray(pages)&&pages.length>0&&pages.length<=24,'The proposal needs 1–24 complete pages.',502);pages.forEach((p:any)=>{text(p.title,'Page title',200);insist(p.vi?.length>0&&p.vi.length<=8&&p.vi.length===p.en?.length,'Both languages need matching passages.',502);p.vi.concat(p.en).forEach((s:any)=>text(s,'Passage',2000));});return Object.fromEntries(pages.map((p:any,i:number)=>[i,{title:p.title,vi:p.vi,en:p.en}]));}
export async function generateCheckpoint(env:any,input:any){
 insist(modelReady(env),'The story model connection is not configured yet.',503);
 const d=await getDraft(env,input.draftId),stage=input.stage;
 insist(d.brief_revision===input.briefRevision,'This draft changed. Refresh before generating.',409);
 insist(stageFormats[stage],'Choose a creative checkpoint.');insist(!active(d.brief),'Studio is already preparing a proposal. Keep the generation tab open.',409);
 const v=d.latest_version?await getVersion(env,d.latest_version):null,script=scriptsFor(d,v);
 if(stage==='scenes')insist(accepted(d.brief,'story'),'Approve the story before preparing scene direction.',409);
 if(stage==='style')insist(accepted(d.brief,'story')&&accepted(d.brief,'scenes'),'Approve both parts of the storyboard before preparing prototypes.',409);
 if(stage==='batches')insist(accepted(d.brief,'style')&&accepted(d.brief,'story')&&accepted(d.brief,'scenes'),'Approve the storyboard and visual prototypes first.',409);
 const page=Number.isInteger(input.page)?input.page:0;
 if(stage==='batches')insist(page>=0&&page<script.length&&page<=(v?.story.pages.length||0),'Choose the next batch or an existing one.');
 if(input.frames)validateFrames(input.frames);
 if(input.referenceFrames)validateFrames(input.referenceFrames);
 const plan=batchPlan(script.length,v,d.brief.studio),batch=plan.find(b=>b.page===page);
 if(stage==='batches')insist(batch,'Choose the start of a planned batch.');
 const batchSize=batch?.count||2;
 const reviseArt=stage==='batches'&&!!input.frames&&d.brief.studio?.decisions?.batches?.status!=='outdated'&&!!v&&v.story.pages.length>=Math.min(page+batchSize,script.length);
 if(stage==='batches'&&page>0&&page===v?.story.pages.length)insist(d.brief.studio?.decisions?.['batch:'+v.id+':'+(plan[plan.findIndex(b=>b.page===page)-1]?.page)]?.status==='accepted','Approve the previous batch before preparing the next one.',409);
 const resuming=input.resume===true&&d.brief.runtime?.stage===stage&&d.brief.runtime?.page===page&&['failed','running'].includes(d.brief.runtime?.status);
 const message=resuming?d.brief.runtime.message||'':typeof input.message==='string'?input.message.trim():'';insist(message.length<=4000,'Keep direction under 4000 characters.');
 const job:any={id:input.backgroundJobId||crypto.randomUUID(),stage,page,status:'running',startedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),message,intent:resuming?'resume':message?'revise':'prepare',model:env.STUDIO_MODEL};
 let locked=await saveBrief(env,{draftId:d.id,briefRevision:d.brief_revision,brief:{runtime:job}});
 const encoder=new TextEncoder();let timer:any;
 const stream=new ReadableStream({start(controller){
  let connected=true;const send=(event:any)=>{if(connected)try{controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));}catch{connected=false;}};
  let live:any={label:'Connecting to the story service',unit:1,total:1,receivedChars:0,lastModelAt:null};let lastSent=0;
  const progress=(extra:any={})=>{live={...live,...extra};send({type:'status',message:live.label,jobId:job.id,startedAt:job.startedAt,elapsedMs:Date.now()-Date.parse(job.startedAt),...live});};
  progress();timer=setInterval(()=>progress({heartbeat:true}),5000);
  const history=(status:string,extra:any={})=>({id:job.id,stage,page,intent:job.intent,model:job.model,startedAt:job.startedAt,finishedAt:new Date().toISOString(),elapsedMs:Date.now()-Date.parse(job.startedAt),status,unit:live.unit,total:live.total,receivedChars:live.receivedChars,pages:live.pages,...extra});
  const runs=(run:any)=>[...(d.brief.runtimeRuns||[]),run].slice(-40);
  // Model work overlaps; revisioned database writes must stay in order.
  let saves=Promise.resolve();
  const persist=()=>{saves=saves.then(async()=>{job.updatedAt=new Date().toISOString();locked=await saveBrief(env,{draftId:d.id,briefRevision:locked.brief_revision,brief:{runtime:{...job,progress:{...live}}}});});return saves;};
  (async()=>{try{
   const promptBrief=structuredClone(d.brief);delete promptBrief.runtime;delete promptBrief.runtimeRuns;
   if(promptBrief.studio){
    if(promptBrief.studio.scriptPages)delete promptBrief.scriptStoryboard; // The accepted script is supplied below.
    delete promptBrief.studio.scriptPages;
    promptBrief.studio.batchQA={}; // Historical model critiques do not steer parent-reviewed page pairs.
    promptBrief.studio.decisions=Object.fromEntries(Object.entries(promptBrief.studio.decisions||{}).filter(([key])=>!key.startsWith('batch:')));
   }
   const storyAssets=v?.story.assets||d.brief.studio?.visual?.prototypeStory?.assets||undefined;
   const context={title:d.title,brief:promptBrief,script,feedback:d.feedback,request:{stage,page:page+1,message},...(stage==='batches'&&storyAssets?{assets:storyAssets}:{}),existingPages:stage==='batches'?v?.story.pages.slice(Math.max(0,page-1),page+batchSize):undefined};
   const runModel=async(format:string,ctx:any,frames:any[]=[],onProgress?:(n:number)=>void)=>modelJSON(env,[{role:'system',content:systemPrompt+'\n'+format+(['style','batches'].includes(stage)?'\n'+paperFormat:'')},{role:'user',content:frames.length?[{type:'text',text:JSON.stringify({...ctx,frameLabels:frames.map((f:any)=>f.label)})},...frames.map((f:any)=>({type:'image_url',image_url:{url:f.image}}))]:JSON.stringify(ctx)}],n=>{if(onProgress){onProgress(n);return;}live.receivedChars=n;live.lastModelAt=new Date().toISOString();if(Date.now()-lastSent>1500){lastSent=Date.now();progress();}});
   let content:any;
   if(stage==='batches'){
    const count=batchSize;
    const signature=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({context,reviseArt}))))).map(b=>b.toString(16).padStart(2,'0')).join('');
    const oldPartial=resuming?d.brief.runtime?.partial:null;
    job.partial=oldPartial?.signature===signature?structuredClone(oldPartial):{signature,pages:{},summaries:{}};
    const pageProgress=Array.from({length:count},(_,offset)=>({page:page+offset+1,status:job.partial.pages[String(page+offset)]?'saved':'drawing',receivedChars:0,elapsedMs:0}));
    const reportPages=(label?:string)=>progress({label:label||live.label,total:count,unit:null,pages:pageProgress.map(p=>({...p})),savedUnits:Object.keys(job.partial.pages).length,receivedChars:pageProgress.reduce((n,p)=>n+p.receivedChars,0)});
    reportPages((reviseArt?'Revising':'Illustrating')+' pages '+(page+1)+(count>1?'–'+(page+count)+' in parallel':''));await persist();
    const existingBatchPages=v?.story?.pages?.length?Array.from({length:count},(_,i)=>page+i+1).filter(p=>p<=v.story.pages.length):[];
    const existingBatchReport=existingBatchPages.length?await assessStory(v.story,{versionId:v.id,pages:existingBatchPages}):null;
    const results=[];
    for(let start=0;start<count;start+=2)results.push(...await Promise.allSettled(Array.from({length:Math.min(2,count-start)},async(_,slot)=>{
     const offset=start+slot;
     const index=page+offset,key=String(index);
     if(job.partial.pages[key]){reportPages('Reusing saved page '+(index+1));return;}
     const started=Date.now(),state=pageProgress[offset];
     try{
     const rebuild=d.brief.studio?.decisions?.batches?.status==='outdated';
     const prevIndex=index-1;
     const prevSource=prevIndex>=0?(job.partial.pages[String(prevIndex)]||(!rebuild?(v?.story.pages[prevIndex]||(page>0?v?.story.pages[page-1]:null)):null)):null;
     const prevNum=prevSource?(job.partial.pages[String(prevIndex)]||(!rebuild&&v?.story.pages[prevIndex])?prevIndex+1:page):null;
     const knownIssues=existingBatchReport&&v?.story.pages[index]?scopedKnownIssues(existingBatchReport,{page:index+1}):undefined;
     const ctx={...context,request:{...context.request,page:index+1,count:1},previousPage:prevSource?{page:prevNum,...prevSource}:undefined,existingPages:v?.story.pages[index]?[{page:index+1,...v.story.pages[index]}]:undefined,...(knownIssues?{knownIssues}:{})};
     const frames=[...(input.referenceFrames||[]),...(input.frames||[]).filter((f:any)=>f.label.startsWith('Page '+(index+1)+','))];
     const format=reviseArt?batchRevisionFormat+'\nFor THIS request revise only page '+(index+1)+'. Return pageEdits:[] if this page does not need changes.':stageFormats.batches+'\nFor THIS request return pages containing EXACTLY ONE page: page '+(index+1)+'. The parent reviews the planned batch; other pages are prepared separately.';
     const unit=await runModel(format,ctx,frames,n=>{state.receivedChars=n;state.elapsedMs=Date.now()-started;live.lastModelAt=new Date().toISOString();if(Date.now()-lastSent>1500){lastSent=Date.now();reportPages();}});text(unit.summary,'Page summary',2000);
     let result;
     if(reviseArt){insist(Array.isArray(unit.pageEdits)&&unit.pageEdits.length<=1,'Return only the requested artwork edit.',502);result=structuredClone(v.story.pages[index]);if(unit.pageEdits.length){insist(unit.pageEdits[0].page===index+1,'Artwork edit names the wrong page.',502);result.art=unit.pageEdits[0].art;}}
     else{insist(unit.pages?.length===1,'Return only the requested illustrated page.',502);result=unit.pages[0];}
     // Narration belongs to the approved script, never to the illustration response.
     result.passages=structuredClone({en:script[index].en,vi:script[index].vi});
     validateStory({title:{en:d.title,vi:d.title},description:{en:d.brief.idea,vi:d.brief.idea},renderer:'paper-layers',...(storyAssets?{assets:storyAssets}:{}),pages:[result]});
     job.partial.pages[key]=result;job.partial.summaries[key]=unit.summary;
     state.status='saved';state.elapsedMs=Date.now()-started;reportPages('Page '+(index+1)+' saved');await persist();
     }catch(e){state.status='failed';state.elapsedMs=Date.now()-started;reportPages('Page '+(index+1)+' paused; keeping completed work');throw e;}
    })));
    // Let the other page finish and save even when one request fails.
    const failed=results.find(r=>r.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
    content={pages:Array.from({length:count},(_,i)=>job.partial.pages[String(page+i)]),summary:Array.from({length:count},(_,i)=>job.partial.summaries[String(page+i)]).join(' ').slice(0,3900)};
   }else{
    progress({label:({story:'Writing the bilingual story',scenes:'Planning character actions',style:'Drawing cast and visual studies'} as Record<string,string>)[stage],unit:1,total:1});
    content=await runModel(stageFormats[stage],context,input.frames||[]);
   }
   progress({label:'Saving the proposal'});

   const current=await getDraft(env,d.id);insist(current.brief_revision===locked.brief_revision,'The draft changed during generation. Refresh before trying again.',409);
   const studio=structuredClone(d.brief.studio||{decisions:{}});studio.decisions||={};let patch:any={},resultVersion:any=null;
   if(content.clarification){patch={runtime:{...job,status:'needs_input',question:text(content.clarification,'Question',1500)}};}
   else{
    text(content.summary,'Proposal summary',4000);
    if(stage==='story'){
     studio.scriptPages=scriptPages(content.pages);checkQuotes(d.brief.signaturePhrases?.phrases||[],content.pages);
     if(content.title?.en&&content.title?.vi)studio.bookMeta={...(studio.bookMeta||{}),title:{en:text(content.title.en,'English book title',200),vi:text(content.title.vi,'Vietnamese book title',200)}};
     if(content.description?.en&&content.description?.vi)studio.bookMeta={...(studio.bookMeta||{}),description:{en:text(content.description.en,'English book description',500),vi:text(content.description.vi,'Vietnamese book description',500)}};
     const phrases=content.signaturePhrases||[];insist(Array.isArray(phrases)&&phrases.length<=50,'Invalid source sayings.',502);for(const q of phrases){text(q.text,'Source saying',2000);insist(['vi','en'].includes(q.language)&&Number.isInteger(q.page)&&q.page>0&&q.page<=content.pages.length,'Invalid source saying page or language.',502);}checkQuotes(phrases,content.pages);
     const old=d.brief.signaturePhrases?.phrases||[],all=[...old,...phrases.filter((q:any)=>!old.some((x:any)=>x.text===q.text))];
     patch={source:text(content.source,'Source telling',4000),sourceReview:{status:'proposed',verified:false,adaptation:text(content.adaptation,'Adaptation',4000),note:'Model-proposed source telling; not independently checked against a retrieved text.'},signaturePhrases:{phrases:all}};
     studio.decisions.scenes={status:'outdated'};studio.decisions.style={status:'outdated'};studio.decisions.batches={status:'outdated'};
    }else if(stage==='scenes'){
     insist(Array.isArray(content.pages)&&content.pages.length===script.length,'Every story page needs a scene plan.',502);
     studio.scenePages=Object.fromEntries(content.pages.map((p:any,i:number)=>{for(const k of ['start','action','target','trigger','result'])text(p[k],k,3000);return [i,Object.fromEntries(['start','action','target','trigger','result'].map(k=>[k,p[k]]))];}));studio.decisions.style={status:'outdated'};studio.decisions.batches={status:'outdated'};
    }else if(stage==='style'){
     const visual=content.visual;text(visual?.material,'Material',3000);text(visual?.characters,'Characters',6000);insist(Array.isArray(visual.palette)&&visual.palette.length>0&&visual.palette.every((c:any)=>typeof c==='string'&&/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)),'Palette must be a list of hex colours.',502);visual.palette=visual.palette.slice(0,8);
     const proto=validateStory(visual.prototypeStory);insist(proto.renderer==='paper-layers'&&proto.pages.length<=8&&proto.pages.every((p:any)=>p.passages.vi.length<=8),'Use up to eight original prototype studies.',502);studio.visual={material:visual.material,characters:visual.characters,palette:visual.palette,prototypes:[],prototypeStory:proto,qa:{status:'pending'}};studio.decisions.batches={status:'outdated'};
    }else if(stage==='batches'){
     insist(Array.isArray(content.pages)&&content.pages.length===batchSize,'Generate only the requested page batch.',502);
     content.pages.forEach((p:any,i:number)=>{for(const lang of ['en','vi'])insist(JSON.stringify(p.passages?.[lang])===JSON.stringify(script[page+i][lang]),'The illustrations changed approved narration. The batch was not saved.',502);});
     const pages=[...(v?.story.pages||[])].slice(0,script.length);pages.splice(page,content.pages.length,...content.pages);
     const bookMeta=d.brief.studio?.bookMeta;
     const story=validateStory({title:bookMeta?.title||v?.story.title||{en:d.title,vi:d.title},description:bookMeta?.description||v?.story.description||{en:d.brief.idea,vi:d.brief.idea},renderer:'paper-layers',...(storyAssets?{assets:storyAssets}:{}),pages,...(v?.story.narration?{narration:v.story.narration}:{})});
     resultVersion=await saveVersion(env,{draftId:d.id,briefRevision:locked.brief_revision,baseVersionId:d.latest_version,story,notes:'Runtime batch pages '+(page+1)+'–'+(page+content.pages.length)+': '+content.summary});
     studio.batchQA||={};
     if(v)for(const [key,qa] of Object.entries(studio.batchQA) as any){if(key===v.id||key.startsWith(v.id+':'))studio.batchQA[resultVersion.versionId+':'+qa.page]=structuredClone(qa);}
     studio.batchQA[resultVersion.versionId+':'+page]={status:'pending',page,count:content.pages.length};
    }
    studio.decisions[stage]={status:'needs_review'};patch={...patch,studio,runtime:{...job,status:'complete',summary:content.summary,versionId:resultVersion?.versionId||null,finishedAt:new Date().toISOString()}};
   }
   delete patch.runtime.partial;patch.runtime.updatedAt=new Date().toISOString();patch.runtime.progress={...live};const run=history(patch.runtime.status,{versionId:resultVersion?.versionId||null});patch.runtimeRuns=runs(run);console.info('studio.run',JSON.stringify(run));
   const saved=await saveBrief(env,{draftId:d.id,briefRevision:locked.brief_revision,brief:patch});send({type:'done',draft:saved});
  }catch(e){
   const errorCode=e instanceof ModelError?e.code:e instanceof Problem?'validation_or_conflict':'unexpected_error';
   const message=e instanceof Problem?e.message:'Preparation stopped unexpectedly. Your saved work is kept. Refresh saved work before retrying.';
   const run=history('failed',{errorCode,error:message,providerStatus:e instanceof ModelError?e.providerStatus:undefined});console.error('studio.run',JSON.stringify(run));
   try{const current=await getDraft(env,d.id);if(current.brief_revision===locked.brief_revision)await saveBrief(env,{draftId:d.id,briefRevision:current.brief_revision,brief:{runtime:{...job,status:'failed',error:message,errorCode,finishedAt:run.finishedAt,progress:{...live}},runtimeRuns:runs(run)}});}catch{}
   send({type:'error',message,errorCode,providerStatus:e instanceof ModelError?e.providerStatus:undefined,jobId:job.id,savedUnits:Object.keys(job.partial?.pages||{}).length});
  }
  finally{clearInterval(timer);try{controller.close();}catch{}}})();
 }});
 return new Response(stream,{headers:{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
export async function inspectFrames(env:any,input:any){
 insist(input.stage!=='batches','Page pairs are reviewed by the parent. Reload Studio to approve these pages or suggest an edit.',409);
 const d=await getDraft(env,input.draftId);insist(d.brief_revision===input.briefRevision,'Refresh before inspecting this version.',409);
 insist(['style','batches'].includes(input.stage),'Choose prototypes or a playable batch.');
 const studio=structuredClone(d.brief.studio),v=input.stage==='batches'?await getVersion(env,input.versionId):null;
 const page=input.page??0;
 if(v)insist(Number.isInteger(page)&&page>=0&&page<v.story.pages.length,'Choose an existing batch.');
 if(v)insist(v.id===d.latest_version&&v.draft_id===d.id,'Inspect the current version of this story.',409);
 const source=v?.story||studio?.visual?.prototypeStory;insist(source,'No artwork to inspect yet.');
 validateFrames(input.frames);
 const result=await modelJSON(env,[{role:'system',content:'You are the illustration quality reviewer for Papercraft Studio. Inspect these rendered frames (entry, movement and ending/reveal states) against their declared purpose. For style prototypes, assess the cast, props and action study described in the prototype captions; do not require a cast study to reenact a numbered page from the story. For playable batches, check the accepted story and corresponding action plan. Check faces, hands, limbs, body support, gaze, contact with props, clothing continuity, composition and source fidelity. Check storybook illustration quality: recognizable organic anatomy, readable expressive faces, coherent connected limbs and props, clear silhouettes, deliberate use of the frame and rich layered-paper detail. Reject crude geometric placeholders, unreadably small characters and large empty areas that make the central action hard to see. Distinguish intentional paper entrance or reveal motion in early frames from defects that remain in the settled frames. Reject material defects. Make fixes actionable: for a wrong-direction gesture, misplaced gaze or detached limb, identify its layer when possible and estimate the joint, current tip and intended target coordinates on the 1000 by 850 canvas (x right, y down). Explain the required geometric correction; do not offer only adjectives. Distinguish story-critical failures from minor polish and label minor observations as such. Before failing, check that each blocking claim is visibly supported and that your proposed coordinates actually move toward the stated target. Do not invent a gaze target from tiny pupil differences: when a paw and a distant landmark lie in the same direction from the face, the frame cannot prove which one the character is looking at. Treat uncertain or subtle gaze alignment as minor polish, not a story-critical failure. Material disconnected anatomy and unreadable central actions still fail. These sampled frames do not prove continuous motion or narration quality. Return JSON {passed:boolean,summary:string,issues:string[]} only. Do not invent inspections not visible in the frames.'},{role:'user',content:[{type:'text',text:JSON.stringify({title:d.title,stage:input.stage,scenePlans:input.stage==='batches'?d.brief.studio?.scenePages:undefined,source,frameLabels:input.frames.map((f:any)=>f.label)})},...input.frames.map((f:any)=>({type:'image_url',image_url:{url:f.image}}))]}]);
 insist(typeof result.passed==='boolean'&&Array.isArray(result.issues),'The visual review was incomplete.',502);text(result.summary,'Visual review',4000);result.issues.forEach((s:any)=>text(s,'Visual issue',2000));
 const qa={jobId:input.backgroundJobId||null,status:result.passed?'passed':'needs_changes',summary:result.summary,issues:result.issues,method:'Model inspection of rendered sampled frames; continuous playback and narration need parent review.',frames:input.frames.map((f:any)=>f.label),at:new Date().toISOString()};
 if(v)studio.batchQA={...(studio.batchQA||{}),[v.id+':'+page]:{...(studio.batchQA?.[v.id+':'+page]||{}),page,count:Math.min(2,v.story.pages.length-page),...qa}};else studio.visual.qa=qa;
 return saveBrief(env,{draftId:d.id,briefRevision:d.brief_revision,brief:{studio}});
}
