import {insist,text} from './story';
import {getDraft,getVersion,saveBrief,addFeedback} from './store';
const stages=['story','scenes','style','batches','publish'];
export async function studioAction(env:any,input:any){
 const d=await getDraft(env,input.draftId);
 insist(!(d.brief.runtime?.status==='running'&&Date.now()-Date.parse(d.brief.runtime.updatedAt||d.brief.runtime.startedAt)<330000),'Wait for the current proposal to finish.',409);
 insist(input.briefRevision===d.brief_revision,'This draft changed. Refresh before saving.',409);
 insist(stages.includes(input.stage),'Choose a story checkpoint.');
 const brief=JSON.parse(JSON.stringify(d.brief)),studio=brief.studio||{decisions:{},scriptPages:{},scenePages:{}};
 studio.decisions||={};studio.scriptPages||={};studio.scenePages||={};
 const v=d.latest_version?await getVersion(env,d.latest_version):null;
 const page=input.page;
 if(input.kind==='request'){
  const scope=input.stage+(Number.isInteger(page)?' · page '+(page+1):'');
  return addFeedback(env,{draftId:d.id,versionId:input.stage==='batches'?v?.id:undefined,text:'['+scope+'] '+text(input.message,'Direction',4000)});
 }
 if(input.kind==='script'){
  insist(Number.isInteger(page)&&page>=0&&page<24,'Choose a page.');
  const p=input.content;
  text(p.title,'Page title',200);
  insist(Array.isArray(p.vi)&&Array.isArray(p.en)&&p.vi.length>0&&p.vi.length<=8&&p.vi.length===p.en.length,'Match the English and Vietnamese passage counts.');
  p.vi.concat(p.en).forEach((s:any)=>text(s,'Passage',2000));
  if(Array.isArray(brief.signaturePhrases?.phrases)){
   brief.signaturePhrases={...brief.signaturePhrases,phrases:brief.signaturePhrases.phrases.filter((q:any)=>q.page!==page+1||p[q.language||'vi'].join('\n').includes(q.text))};
  }
  studio.scriptPages[page]={title:p.title,vi:p.vi,en:p.en,baseVersionId:v?.id||null,updatedAt:new Date().toISOString()};
  studio.decisions.story={status:'needs_review'};studio.decisions.scenes={status:'outdated'};studio.decisions.style={status:'outdated'};studio.decisions.batches={status:'outdated'};
 }else if(input.kind==='scene'){
  insist(Number.isInteger(page)&&page>=0&&page<24,'Choose a page.');
  const c=input.content;
  for(const key of ['start','action','target','trigger','result'])text(c[key],key,3000);
  studio.scenePages[page]=Object.fromEntries(['start','action','target','trigger','result'].map(k=>[k,c[k]]));
  studio.decisions.scenes={status:'needs_review'};studio.decisions.style={status:'outdated'};studio.decisions.batches={status:'outdated'};
 }else if(input.kind==='style'){
  const c=input.content;text(c.material,'Paper style',3000);text(c.characters,'Character direction',6000);
  insist(Array.isArray(c.palette)&&c.palette.length>0&&c.palette.length<=8&&c.palette.every((x:any)=>/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(x)),'Choose up to eight palette colours.');
  insist(Array.isArray(c.prototypes)&&c.prototypes.length<=16,'Use up to sixteen prototype references.');
  for(const p of c.prototypes){text(p.label,'Prototype label',120);insist(typeof p.url==='string'&&p.url.startsWith('https://'),'Prototype images need an HTTPS URL.');}
  studio.visual={...studio.visual,material:c.material,characters:c.characters,palette:c.palette,prototypes:c.prototypes,...(studio.visual?.prototypeStory?{qa:{status:'needs_changes',issues:['Update the prototypes to match the parent’s edited visual direction.']}}:{})};
  studio.decisions.style={status:'needs_review'};studio.decisions.batches={status:'outdated'};
 }else if(input.kind==='remove_quote'){
  const c=input.content||{},targetText=text(c.text,'Quote',2000),targetPage=Number(c.page),targetLang=c.language||'vi';
  const prev=brief.signaturePhrases?.phrases||[];
  brief.signaturePhrases={...brief.signaturePhrases,phrases:prev.filter((q:any)=>!(q.text===targetText&&(!Number.isInteger(targetPage)||q.page===targetPage)&&(q.language||'vi')===targetLang))};
 }else if(input.kind==='accept'){
  const key=input.stage==='batches'?'batch:'+v?.id+':'+page:input.stage;
  if(input.stage==='story')insist(v?.story.pages.length||Object.keys(studio.scriptPages).length||brief.scriptStoryboard?.pages?.length,'Create a storyboard before accepting it.');
  if(input.stage==='scenes')insist(Object.keys(studio.scenePages).length||brief.sceneDirection?.length,'Add scene direction before accepting it.');
  if(input.stage==='style')insist(studio.visual?.prototypeStory?.pages?.length||studio.visual?.prototypes?.length||brief.checkpoints?.visualStyle?.status==='accepted','Add actual prototype references before accepting the visual style.');
  if(input.stage==='batches')insist(v&&Number.isInteger(page)&&page>=0&&page<v.story.pages.length,'Choose an existing page batch.');
  studio.decisions[key]={status:'accepted',versionId:v?.id||null,briefRevision:d.brief_revision,parentEvidence:'Accepted in the parent workspace',at:new Date().toISOString()};
 }else insist(false,'Unknown studio action.');
 brief.studio=studio;
 return saveBrief(env,{draftId:d.id,briefRevision:d.brief_revision,brief});
}
