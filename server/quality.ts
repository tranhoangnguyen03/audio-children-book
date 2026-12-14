import {auditStoryCues,passages} from './story';

export const RUBRIC_VERSION='q1';

export type QualityGeneration=1|2|3|4|null;

export type Finding={
 ruleId:string;
 tier:1|2|3;
 severity:'error'|'advisory';
 facet:'story'|'visuals'|'animation'|'audio'|'metadata';
 location:{
  page?:number;
  beat?:number;
  language?:'en'|'vi';
  layerId?:string;
  assetId?:string;
 };
 evidence:string;
 fix:string|null;
};

export type NotAssessed={
 ruleId:string;
 location?:{page?:number};
 reason:string;
};

export type QualityReport={
 rubricVersion:string;
 versionId:string|null;
 storyDigest:string;
 generation:QualityGeneration;
 scope:{kind:'book'|'pages';pages?:number[]};
 findings:Finding[];
 notAssessed:NotAssessed[];
};

export type StoryMetrics={
 pageCount:number;
 beatCount:number;
 avgWordsEn:number;
 avgWordsVi:number;
 jsonBytes:number;
 layerCount:number;
 avgLayersPerPage:number;
 motionLayerCount:number;
 motionPct:number;
 swayOnlyCount:number;
 parentLayerCount:number;
 assetCount:number;
 assetLayerCount:number;
 poseGroupLayerCount:number;
 ungroupedTimedCount:number;
 multiBeatTimedCount:number;
 unboundedTimedCount:number;
 cueCount:number;
 cueStatus:'absent'|'verified'|'unverified'|'stale';
 deliveries:Record<string,number>;
 voiceLabel:string;
};

export type AudioInventory={
 ready:number;
 total:number;
 missingHashes?:string[];
 alignMissingHashes?:string[];
};

export type AssessOptions={
 versionId?:string|null;
 pages?:number[];
 audio?:AudioInventory;
};

function isPlain(v:any){return !!v&&typeof v==='object'&&!Array.isArray(v);}

function canonical(v:any):any{
 if(Array.isArray(v))return v.map(canonical);
 if(isPlain(v)){
  const out:Record<string,any>={};
  for(const k of Object.keys(v).sort())if(v[k]!==undefined)out[k]=canonical(v[k]);
  return out;
 }
 return v;
}

export async function storyDigest(story:any):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify(canonical(story)));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}

function wordCount(text:string){
 const trimmed=String(text||'').trim();
 return trimmed?trimmed.split(/\s+/).length:0;
}

export function detectGeneration(story:any):QualityGeneration{
 if(!story||story.renderer!=='paper-layers'||!Array.isArray(story.pages)||!story.pages.length)return null;
 const hasAssets=isPlain(story.assets)&&Object.keys(story.assets).length>0;
 let hasAssetLayer=false,hasParent=false,hasCues=false,hasPoseGroup=false,hasTimed=false,layers=0,motion=0;
 for(const p of story.pages){
  if(isPlain(p?.cues)&&Object.keys(p.cues).length>0)hasCues=true;
  for(const l of p?.art?.layers||[]){
   layers++;
   if(l?.asset)hasAssetLayer=true;
   if(l?.parent)hasParent=true;
   if(l?.poseGroup)hasPoseGroup=true;
   if(l?.fromTime!=null||l?.toTime!=null)hasTimed=true;
   if(Array.isArray(l?.motion)&&l.motion.length>=2)motion++;
  }
 }
 if(hasAssets||hasAssetLayer||hasParent||hasCues)return 4;
 if(hasPoseGroup)return 3;
 if(hasTimed||(layers>0&&motion/layers>=0.15))return 2;
 return 1;
}

function voiceLabelFor(narration:any){
 if(!isPlain(narration))return 'unknown';
 if(narration.voice&&narration.model)return `${narration.voice} (${narration.model})`;
 const en=narration.voices?.en?.voice||narration.voice||'unknown';
 const vi=narration.voices?.vi?.voice||en;
 const model=narration.voices?.en?.model||narration.model||'unknown';
 return en===vi?`${en} (${model})`:`${en}/${vi} (${model})`;
}

export async function storyMetrics(story:any):Promise<StoryMetrics>{
 const pages=Array.isArray(story?.pages)?story.pages:[];
 let beatCount=0,wordsEn=0,wordsVi=0,layerCount=0,motionLayerCount=0,swayOnlyCount=0,parentLayerCount=0,assetLayerCount=0,poseGroupLayerCount=0,ungroupedTimedCount=0,multiBeatTimedCount=0,unboundedTimedCount=0;
 const deliveries:Record<string,number>={};
 for(const p of pages){
  const en=Array.isArray(p?.passages?.en)?p.passages.en:[];
  const vi=Array.isArray(p?.passages?.vi)?p.passages.vi:[];
  const pageBeats=Math.max(en.length,vi.length);
  const lastBeat=Math.max(0,pageBeats-1);
  beatCount+=pageBeats;
  for(const s of en)wordsEn+=wordCount(s);
  for(const s of vi)wordsVi+=wordCount(s);
  for(const lang of ['en','vi']){
   const d=p?.narrationDelivery?.[lang]||'warm';
   deliveries[d]=(deliveries[d]||0)+1;
  }
  for(const l of p?.art?.layers||[]){
   layerCount++;
   const hasMotion=Array.isArray(l?.motion)&&l.motion.length>=2;
   if(hasMotion)motionLayerCount++;
   else if(l?.sway)swayOnlyCount++;
   if(l?.parent)parentLayerCount++;
   if(l?.asset)assetLayerCount++;
   if(l?.poseGroup)poseGroupLayerCount++;
   const timed=l?.fromTime!=null||l?.toTime!=null;
   if(timed&&!l?.poseGroup)ungroupedTimedCount++;
   const fromBeat=Number.isInteger(l?.fromBeat)?l.fromBeat:0;
   if(timed){
    if(Number.isInteger(l?.toBeat)&&l.toBeat>fromBeat)multiBeatTimedCount++;
    else if(l?.toBeat==null&&fromBeat<lastBeat)unboundedTimedCount++;
   }
  }
 }
 const cueAudit=await auditStoryCues(story);
 const jsonBytes=new TextEncoder().encode(JSON.stringify(story)).length;
 return {
  pageCount:pages.length,
  beatCount,
  avgWordsEn:beatCount?Math.round((wordsEn/beatCount)*10)/10:0,
  avgWordsVi:beatCount?Math.round((wordsVi/beatCount)*10)/10:0,
  jsonBytes,
  layerCount,
  avgLayersPerPage:pages.length?Math.round((layerCount/pages.length)*10)/10:0,
  motionLayerCount,
  motionPct:layerCount?Math.round((motionLayerCount/layerCount)*1000)/10:0,
  swayOnlyCount,
  parentLayerCount,
  assetCount:isPlain(story?.assets)?Object.keys(story.assets).length:0,
  assetLayerCount,
  poseGroupLayerCount,
  ungroupedTimedCount,
  multiBeatTimedCount,
  unboundedTimedCount,
  cueCount:cueAudit.cueCount,
  cueStatus:cueAudit.status as StoryMetrics['cueStatus'],
  deliveries,
  voiceLabel:voiceLabelFor(story?.narration)
 };
}

const TITLE_PREFIX_RE=/^\s*\d+\s*[·.\-:]\s+/;
const TAP_CUE_EN_RE=/\b(tap|click|press)\s+(the\s+button|the\s+screen|here|below|to\s+see|to\s+reveal|to\s+continue|next)\b/i;
const TAP_CUE_VI_RE=/\b(chạm|nhấn|bấm)\s+(vào\s+nút|vào\s+màn\s+hình|nút|để\s+xem|để\s+tiếp\s+tục)\b/i;

export async function assessStory(story:any,opts:AssessOptions={}):Promise<QualityReport>{
 const pages=Array.isArray(story?.pages)?story.pages:[];
 const generation=detectGeneration(story);
 const digest=await storyDigest(story);
 const pageFilter=Array.isArray(opts.pages)&&opts.pages.length
  ? [...new Set(opts.pages.filter(p=>Number.isInteger(p)&&p>=1&&p<=pages.length))].sort((a,b)=>a-b)
  : null;
 const pageIndices=pageFilter?pageFilter.map(p=>p-1):pages.map((_:any,i:number)=>i);
 const findings:Finding[]=[];
 const notAssessed:NotAssessed[]=[{ruleId:'tier2.rendered-geometry',reason:'tier2-not-run'}];

 const cueAudit=await auditStoryCues(story);
 const scopedCues=pageFilter?cueAudit.cues.filter((c:any)=>pageFilter.includes(c.page)):cueAudit.cues;
 if(scopedCues.length===0){
  notAssessed.push({ruleId:'cues.alignment',reason:'zero-cues'});
 }else{
  for(const c of scopedCues){
   for(const lang of ['en','vi'] as const){
    const st=c.status[lang];
    if(st==='stale'||st==='needs_reverify'){
     findings.push({
      ruleId:'timing.stale-cue',
      tier:1,
      severity:'advisory',
      facet:'animation',
      location:{page:c.page,beat:c.beat,language:lang},
      evidence:`Cue "${c.id}" (${lang.toUpperCase()}) is ${st} relative to current narration.`,
      fix:`Re-align speech cue "${c.id}" on page ${c.page} with the current narration.`
     });
    }else if(st==='unverified'){
     findings.push({
      ruleId:'timing.unverified-cue',
      tier:1,
      severity:'advisory',
      facet:'animation',
      location:{page:c.page,beat:c.beat,language:lang},
      evidence:`Cue "${c.id}" (${lang.toUpperCase()}) has not been timestamp-verified yet.`,
      fix:null
     });
    }
   }
  }
 }

 let anyPoseGroup=false;
 for(const idx of pageIndices){
  const pageNum=idx+1;
  const p=pages[idx];
  if(!p)continue;

  for(const lang of ['en','vi'] as const){
   const t=String(p?.title?.[lang]||'');
   if(TITLE_PREFIX_RE.test(t)){
    findings.push({
     ruleId:'metadata.title-prefix',
     tier:1,
     severity:'advisory',
     facet:'metadata',
     location:{page:pageNum,language:lang},
     evidence:`Page ${pageNum} ${lang.toUpperCase()} title starts with a raw number prefix: "${t.slice(0,40)}".`,
     fix:`Remove the numeric prefix from page ${pageNum} title.`
    });
   }
  }

  for(const lang of ['en','vi'] as const){
   const beats=Array.isArray(p?.passages?.[lang])?p.passages[lang]:[];
   beats.forEach((txt:string,beat:number)=>{
    const words=wordCount(txt);
    if(words>45){
     findings.push({
      ruleId:'story.dense-beat',
      tier:1,
      severity:'advisory',
      facet:'story',
      location:{page:pageNum,beat,language:lang},
      evidence:`Passage ${beat+1} (${lang.toUpperCase()}) on page ${pageNum} has ${words} words (>45).`,
      fix:`Trim passage ${beat+1} (${lang.toUpperCase()}) on page ${pageNum} so it reads more comfortably aloud.`
     });
    }
    const tapMatch=(lang==='en'?TAP_CUE_EN_RE:TAP_CUE_VI_RE).exec(String(txt||''));
    if(tapMatch){
     findings.push({
      ruleId:'story.spoken-tap-cue',
      tier:1,
      severity:'advisory',
      facet:'story',
      location:{page:pageNum,beat,language:lang},
      evidence:`Passage ${beat+1} (${lang.toUpperCase()}) includes probable spoken tap phrasing ("${tapMatch[0]}").`,
      fix:`Remove the spoken tap instruction from passage ${beat+1} on page ${pageNum}.`
     });
    }
   });
  }

  const layers=Array.isArray(p?.art?.layers)?p.art.layers:[];
  const motionIds=new Set<string>();
  for(const l of layers){
   if(Array.isArray(l?.motion)&&l.motion.length>=2&&l.id)motionIds.add(l.id);
  }
  const hasAnyMotion=layers.some((l:any)=>(Array.isArray(l?.motion)&&l.motion.length>=2)||(l?.parent&&motionIds.has(l.parent)));
  if(layers.length>=4&&!hasAnyMotion){
   findings.push({
    ruleId:'animation.low-motion-page',
    tier:1,
    severity:'advisory',
    facet:'animation',
    location:{page:pageNum},
    evidence:`Page ${pageNum} has ${layers.length} layers and 0 motion-keyframed layers.`,
    fix:`Add gentle paper-layer motion keyframes to the main action on page ${pageNum}.`
   });
  }

  const lastBeat=Math.max(0,Math.max(p?.passages?.en?.length||0,p?.passages?.vi?.length||0)-1);
  layers.forEach((l:any,layerIdx:number)=>{
   const layerId=typeof l?.id==='string'&&l.id?l.id:`layer-${layerIdx}`;
   if(l?.poseGroup)anyPoseGroup=true;
   const fromBeat=Number.isInteger(l?.fromBeat)?l.fromBeat:0;
   const timed=l?.fromTime!=null||l?.toTime!=null;
   if(timed&&Number.isInteger(l?.toBeat)&&l.toBeat>fromBeat){
    findings.push({
     ruleId:'timing.multi-beat-window',
     tier:1,
     severity:'advisory',
     facet:'animation',
     location:{page:pageNum,beat:fromBeat,layerId,...(l?.asset?{assetId:l.asset}:{})},
     evidence:`Layer "${layerId}" spans beats ${fromBeat}..${l.toBeat} while also using a timed window (${l.fromTime??0}s..${l.toTime??'end'}).`,
     fix:`Clean up multi-beat timed animation on page ${pageNum} so "${layerId}" stays within one beat.`
    });
   }else if(timed&&l?.toBeat==null&&fromBeat<lastBeat){
    findings.push({
     ruleId:'timing.unbounded-timed-span',
     tier:1,
     severity:'advisory',
     facet:'animation',
     location:{page:pageNum,beat:fromBeat,layerId,...(l?.asset?{assetId:l.asset}:{})},
     evidence:`Timed layer "${layerId}" (${l.fromTime??0}s..${l.toTime??'end'}) starts on beat ${fromBeat} with no toBeat on a ${lastBeat+1}-beat page, so it persists across later beats.`,
     fix:`Set toBeat: ${fromBeat} on timed layer "${layerId}" on page ${pageNum} if it belongs only to beat ${fromBeat+1}.`
    });
   }
   if(timed&&!l?.poseGroup){
    findings.push({
     ruleId:'timing.ungrouped-timed-candidate',
     tier:1,
     severity:'advisory',
     facet:'animation',
     location:{page:pageNum,beat:fromBeat,layerId,...(l?.asset?{assetId:l.asset}:{})},
     evidence:`Timed layer "${layerId}" (${l.fromTime??0}s..${l.toTime??'end'}) has no poseGroup (candidate for pose-swap grouping).`,
     fix:`Group timed character poses on page ${pageNum} with matching poseGroup tags where "${layerId}" swaps poses.`
    });
   }
  });
 }

 if((generation===1||generation===2)&&!anyPoseGroup){
  notAssessed.push({ruleId:'poseGroup.structure',reason:`legacy-gen-${generation}-no-pose-groups`});
 }

 if(opts.audio){
  const missing=opts.audio.missingHashes||[];
  if(missing.length>0){
   findings.push({
    ruleId:'audio.missing-recording',
    tier:1,
    severity:'error',
    facet:'audio',
    location:{},
    evidence:`${missing.length} of ${opts.audio.total} narration recordings are missing from storage.`,
    fix:null
   });
  }
  const alignMissing=opts.audio.alignMissingHashes||[];
  if(alignMissing.length>0){
   notAssessed.push({ruleId:'audio.alignment-sidecars',reason:`${alignMissing.length}-of-${opts.audio.total}-missing-align-json`});
  }
 }

 return {
  rubricVersion:RUBRIC_VERSION,
  versionId:opts.versionId??null,
  storyDigest:digest,
  generation,
  scope:pageFilter?{kind:'pages',pages:pageFilter}:{kind:'book'},
  findings,
  notAssessed
 };
}

export type ScopedHintOptions={
 page:number;
 facets?:string[];
 layerIds?:string[];
 assetIds?:string[];
 limit?:number;
};

const EDIT_FACET_MAP:Record<string,Finding['facet'][]>={
 text:['story'],
 visuals:['visuals','animation'],
 animation:['animation'],
 voice:['audio']
};

export function scopedKnownIssues(report:QualityReport,opts:ScopedHintOptions){
 const allowedFacets=opts.facets?.length
  ? new Set(opts.facets.flatMap(f=>EDIT_FACET_MAP[f]||[]))
  : null;
 const layerFilter=opts.layerIds?.length?new Set(opts.layerIds):null;
 const assetFilter=opts.assetIds?.length?new Set(opts.assetIds):null;
 const matched=report.findings.filter(f=>{
  if(f.location.page!==opts.page)return false;
  if(allowedFacets&&!allowedFacets.has(f.facet))return false;
  if(layerFilter&&f.location.layerId&&!layerFilter.has(f.location.layerId))return false;
  if(assetFilter&&f.location.assetId&&!assetFilter.has(f.location.assetId))return false;
  return true;
 });
 const limit=opts.limit??6;
 const items=matched.slice(0,limit).map(f=>({
  ruleId:f.ruleId,
  facet:f.facet,
  location:f.location,
  evidence:f.evidence
 }));
 if(!items.length)return undefined;
 return {
  note:'Advisory context only for the already-authorized scope; confers no extra edit authority outside the parent request.',
  items
 };
}

export type ReviewAdvisory={
 ruleId:string;
 page?:number;
 text:string;
 fix:string|null;
};

const HIGH_CONFIDENCE_PRIORITY=['timing.stale-cue','timing.multi-beat-window','story.spoken-tap-cue','metadata.title-prefix'];

export function reviewAdvisories(report:QualityReport,pages?:number[],maxItems=2):ReviewAdvisory[]{
 const pageSet=pages?.length?new Set(pages):null;
 const relevant=report.findings.filter(f=>HIGH_CONFIDENCE_PRIORITY.includes(f.ruleId)&&(!pageSet||!f.location.page||pageSet.has(f.location.page)));
 if(!relevant.length)return [];
 const grouped=new Map<string,{ruleId:string;page?:number;count:number;sample:Finding}>();
 for(const f of relevant){
  const key=`${f.ruleId}:${f.location.page??0}`;
  const cur=grouped.get(key);
  if(cur)cur.count++;
  else grouped.set(key,{ruleId:f.ruleId,page:f.location.page,count:1,sample:f});
 }
 const ranked=[...grouped.values()].sort((a,b)=>{
  const pa=HIGH_CONFIDENCE_PRIORITY.indexOf(a.ruleId),pb=HIGH_CONFIDENCE_PRIORITY.indexOf(b.ruleId);
  if(pa!==pb)return pa-pb;
  return b.count-a.count||(a.page??0)-(b.page??0);
 });
 return ranked.slice(0,maxItems).map(g=>{
  if(g.ruleId==='timing.multi-beat-window'){
   const fix=g.page?`Clean up multi-beat timed animation on page ${g.page} so each pose stays in one beat`:g.sample.fix;
   return {
    ruleId:g.ruleId,
    page:g.page,
    text:`Page ${g.page} has ${g.count} layer${g.count===1?'':'s'} mixing multi-beat spans with timed windows — say "${fix}" to tidy it.`,
    fix
   };
  }
  if(g.ruleId==='metadata.title-prefix'){
   const fix=`Remove the numeric prefix from page ${g.page} title`;
   return {
    ruleId:g.ruleId,
    page:g.page,
    text:`Page ${g.page} title starts with a raw number prefix — say "${fix}" to clean it up.`,
    fix
   };
  }
  if(g.ruleId==='timing.stale-cue'){
   const fix=g.sample.fix;
   return {
    ruleId:g.ruleId,
    page:g.page,
    text:`${g.sample.evidence}${fix?` Say "${fix}" to update it.`:''}`,
    fix
   };
  }
  return {
   ruleId:g.ruleId,
   page:g.page,
   text:`${g.sample.evidence}${g.sample.fix?` Say "${g.sample.fix}" to adjust it.`:''}`,
   fix:g.sample.fix
  };
 });
}

function findingKey(f:Finding){
 return [f.ruleId,f.location.page??'',f.location.beat??'',f.location.language??'',f.location.layerId??'',f.location.assetId??''].join('|');
}

export async function diffQualityReports(beforeStory:any,afterStory:any,beforeReport:QualityReport,afterReport:QualityReport){
 const beforeMap=new Map<string,Finding[]>();
 for(const f of beforeReport.findings){
  const k=findingKey(f);
  const arr=beforeMap.get(k)||[];
  arr.push(f);
  beforeMap.set(k,arr);
 }
 const afterMap=new Map<string,Finding[]>();
 for(const f of afterReport.findings){
  const k=findingKey(f);
  const arr=afterMap.get(k)||[];
  arr.push(f);
  afterMap.set(k,arr);
 }
 const resolved:Finding[]=[];
 const introduced:Finding[]=[];
 let unchangedCount=0;
 for(const [k,list] of beforeMap){
  const nextList=afterMap.get(k)||[];
  const kept=Math.min(list.length,nextList.length);
  unchangedCount+=kept;
  for(let i=kept;i<list.length;i++)resolved.push(list[i]);
 }
 for(const [k,list] of afterMap){
  const prevList=beforeMap.get(k)||[];
  for(let i=prevList.length;i<list.length;i++)introduced.push(list[i]);
 }
 const [bm,am,bp,ap]=await Promise.all([storyMetrics(beforeStory),storyMetrics(afterStory),passages(beforeStory),passages(afterStory)]);
 const beforeHashes=new Set(bp.map((p:any)=>p.hash));
 const newAudioHashes=ap.filter((p:any)=>!beforeHashes.has(p.hash)).map((p:any)=>p.hash);
 return {
  rubricVersion:RUBRIC_VERSION,
  beforeVersionId:beforeReport.versionId,
  afterVersionId:afterReport.versionId,
  digestChanged:beforeReport.storyDigest!==afterReport.storyDigest,
  resolved,
  introduced,
  unchangedCount,
  passagesIdentical:newAudioHashes.length===0&&bp.length===ap.length,
  newAudioHashesCount:newAudioHashes.length,
  metrics:{
   before:bm,
   after:am,
   delta:{
    multiBeatTimedCount:am.multiBeatTimedCount-bm.multiBeatTimedCount,
    unboundedTimedCount:am.unboundedTimedCount-bm.unboundedTimedCount,
    ungroupedTimedCount:am.ungroupedTimedCount-bm.ungroupedTimedCount,
    poseGroupLayerCount:am.poseGroupLayerCount-bm.poseGroupLayerCount,
    motionLayerCount:am.motionLayerCount-bm.motionLayerCount,
    layerCount:am.layerCount-bm.layerCount
   }
  }
 };
}
