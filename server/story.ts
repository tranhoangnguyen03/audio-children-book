export const VOICE={gender:'female',provider:'ElevenLabs',model:'eleven_v4',voice:'Sarah',voiceId:'EXAVITQu4vr4xnSDxMaL'};
const voiceOk=(v:any)=>v&&typeof v==='object'&&typeof v.voiceId==='string'&&/^[a-zA-Z0-9_-]{4,64}$/.test(v.voiceId)&&typeof v.model==='string'&&/^[a-zA-Z0-9._-]{2,64}$/.test(v.model);
function validNarration(n:any){
  if(!voiceOk(n))return null;
  const out:any={gender:typeof n.gender==='string'?n.gender:'female',provider:typeof n.provider==='string'?n.provider:'ElevenLabs',model:n.model,voice:typeof n.voice==='string'?n.voice:VOICE.voice,voiceId:n.voiceId};
  if(voiceOk(n.voices?.en)&&voiceOk(n.voices?.vi)){
    out.voices={
      en:{voice:typeof n.voices.en.voice==='string'?n.voices.en.voice:'Jessica',voiceId:n.voices.en.voiceId,model:n.voices.en.model},
      vi:{voice:typeof n.voices.vi.voice==='string'?n.voices.vi.voice:'Miu',voiceId:n.voices.vi.voiceId,model:n.voices.vi.model}
    };
  }
  return out;
}
export function voiceFor(narration:any,language:string){
  const perLang=narration?.voices?.[language];
  if(voiceOk(perLang))return {voiceId:perLang.voiceId,model:perLang.model};
  if(voiceOk(narration))return {voiceId:narration.voiceId,model:narration.model};
  return {voiceId:VOICE.voiceId,model:VOICE.model};
}
export class Problem extends Error {constructor(public status:number,message:string){super(message);}}
export function insist(ok:unknown,message:string,status=400):asserts ok {if(!ok)throw new Problem(status,message);}
export function text(value:any,name:string,max=12000){insist(typeof value==='string'&&value.trim().length>0&&value.length<=max,`${name} must contain 1–${max} characters.`);return value.trim();}
function bilingual(value:any,name:string){insist(value&&typeof value==='object',`${name} needs English and Vietnamese.`);for(const lang of ['en','vi'])text(value[lang],`${name}.${lang}`);}
const isObj=(v:any)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const idPattern=/^[a-z0-9][a-z0-9_-]{0,63}$/i;
const variantPattern=/^[a-z0-9][a-z0-9_:-]{0,63}$/i;
function validatePaths(paths:any,label:string,min=1,max=40){
  insist(Array.isArray(paths)&&paths.length>=min&&paths.length<=max,`${label} needs ${min}–${max} paths.`);
  for(const path of paths){
    insist(isObj(path),`${label} path must be an object.`);
    text(path.d,'Path',8000);
    insist(/^[MmZzLlHhVvCcSsQqTtAa0-9.,eE+\s-]+$/.test(path.d),'Use SVG path commands and numbers only.');
    insist(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(path.fill),'Path fill must be a hex colour.');
  }
}
function validateAssets(assets:any){
  insist(isObj(assets),'Story assets must be an object.');
  const ids=Object.keys(assets);
  insist(ids.length>=1&&ids.length<=40,'Story assets must contain 1–40 entries.');
  for(const id of ids){
    insist(idPattern.test(id),`Asset id "${id}" must use 1–64 letters, digits, hyphens or underscores.`);
    const def=assets[id];insist(isObj(def),`Asset "${id}" must be an object.`);
    insist(Object.keys(def).every(k=>['label','parts','variants'].includes(k)),`Asset "${id}" has an unsupported field.`);
    if(def.label!=null)text(def.label,`Asset "${id}" label`,120);
    insist(isObj(def.parts),`Asset "${id}" needs a parts map.`);
    const partNames=Object.keys(def.parts);
    insist(partNames.length>=1&&partNames.length<=30,`Asset "${id}" needs 1–30 parts.`);
    let totalPaths=0;
    for(const part of partNames){
      insist(idPattern.test(part),`Asset "${id}" part "${part}" has an invalid name.`);
      validatePaths(def.parts[part],`Asset "${id}" part "${part}"`,0,40);
      totalPaths+=def.parts[part].length;
    }
    insist(totalPaths>=1,`Asset "${id}" must define at least one path.`);
    if(def.variants!=null){
      insist(isObj(def.variants),`Asset "${id}" variants must be an object.`);
      const variantNames=Object.keys(def.variants);
      insist(variantNames.length<=24,`Asset "${id}" supports up to 24 variants.`);
      for(const vName of variantNames){
        insist(variantPattern.test(vName),`Asset "${id}" variant "${vName}" has an invalid name.`);
        const patch=def.variants[vName];insist(isObj(patch),`Asset "${id}" variant "${vName}" must be a parts map.`);
        const pNames=Object.keys(patch);insist(pNames.length<=30,`Asset "${id}" variant "${vName}" has too many parts.`);
        for(const pName of pNames){
          insist(idPattern.test(pName),`Asset "${id}" variant "${vName}" part "${pName}" has an invalid name.`);
          validatePaths(patch[pName],`Asset "${id}" variant "${vName}" part "${pName}"`,0,40);
        }
      }
    }
  }
}
function countResolvedAssetPaths(layer:any,assets:any){
  const def=assets[layer.asset];
  const merged=new Map<string,any[]>();
  if(def.parts)for(const [k,v] of Object.entries<any>(def.parts))merged.set(k,v);
  if(Array.isArray(layer.variants)&&def.variants){
    for(const vName of layer.variants){
      const patch=def.variants[vName];
      if(patch)for(const [k,v] of Object.entries<any>(patch))merged.set(k,v);
    }
  }
  if(layer.overrides)for(const [k,v] of Object.entries<any>(layer.overrides))merged.set(k,v);
  let total=Array.isArray(layer.paths)?layer.paths.length:0;
  for(const list of merged.values())if(Array.isArray(list))total+=list.length;
  return total;
}
export function validateStory(s:any){
  insist(s&&typeof s==='object','A story object is required.');bilingual(s.title,'title');bilingual(s.description,'description');
  insist(Array.isArray(s.pages)&&s.pages.length>=1&&s.pages.length<=24,'Use 1–24 pages.');
  insist(s.renderer==='paper-layers'||s.renderer==='little-red','Choose paper-layers or the existing little-red renderer.');
  if(s.renderer==='little-red')insist(s.pages.length===7,'The existing Little Red scene has seven pages.');
  if(s.assets!=null){insist(s.renderer==='paper-layers','Reusable assets require the paper-layers renderer.');validateAssets(s.assets);}
  for(const [i,p] of s.pages.entries()){
    bilingual(p.title,`Page ${i+1} title`);
    if(p.narrationDelivery)insist(Object.keys(p.narrationDelivery).every(k=>['en','vi'].includes(k))&&Object.values(p.narrationDelivery).every(v=>['warm','calm','cheerful'].includes(String(v))),'Invalid narration delivery.');
    const n=p.passages?.en?.length;insist(n>=1&&n<=8&&p.passages?.vi?.length===n,`Page ${i+1}: match English and Vietnamese passage counts (1–8).`);
    for(const lang of ['en','vi']){p.passages[lang].forEach((v:any)=>text(v,'Passage',2000));insist(Array.isArray(p.actions?.[lang])&&p.actions[lang].length===n-1,'Provide one action label for each reveal.');p.actions[lang].forEach((v:any)=>text(v,'Action',100));}
    if(p.hotspot!=null)insist(Array.isArray(p.hotspot)&&p.hotspot.length===4&&p.hotspot.every((v:any)=>Number.isFinite(v)&&v>=0&&v<=100),'Hotspots use four percentages.');
    if(p.cues!=null){
      insist(isObj(p.cues),'Page cues must be an object.');
      const entries=Object.entries(p.cues);insist(entries.length<=16,'Use up to 16 cues per page.');
      for(const [cueId,cue] of entries as [string,any][]){
        insist(idPattern.test(cueId),'Cue id must use 1–64 letters, digits, hyphens or underscores.');
        insist(isObj(cue),'Each cue must be an object.');
        if(cue.beat!=null)insist(Number.isInteger(cue.beat)&&cue.beat>=0&&cue.beat<n,'Cue beat is outside this page.');
        insist(cue.at&&typeof cue.at==='object','Cue needs per-language timestamps.');
        for(const lang of ['en','vi'])insist(Number.isFinite(cue.at[lang])&&cue.at[lang]>=0&&cue.at[lang]<=30,'Cue timestamps must be within 0–30 seconds.');
        for(const k of ['fallback','pageEntryAt'])if(cue[k]!=null)insist(Number.isFinite(cue[k])&&cue[k]>=0&&cue[k]<=30,`Cue ${k} must be within 0–30 seconds.`);
        if(cue.phrase!=null){insist(isObj(cue.phrase),'Cue phrase must be an object.');for(const lang of ['en','vi'])if(cue.phrase[lang]!=null)text(cue.phrase[lang],`Cue phrase.${lang}`,200);}
        if(cue.clipHash!=null){insist(isObj(cue.clipHash),'Cue clipHash must be an object.');for(const lang of ['en','vi'])if(cue.clipHash[lang]!=null)insist(typeof cue.clipHash[lang]==='string'&&/^[0-9a-f]{64}$/.test(cue.clipHash[lang]),'Cue clipHash must be a SHA-256 hex string.');}
        if(cue.verified!=null){insist(isObj(cue.verified),'Cue verified must be an object.');for(const lang of ['en','vi'])if(cue.verified[lang]!=null)insist(typeof cue.verified[lang]==='boolean','Cue verified flags must be boolean.');}
      }
    }
    if(s.renderer==='paper-layers'){
      insist(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(p.art?.background),'Each page needs a background hex colour.');
      insist(Array.isArray(p.art?.layers)&&p.art.layers.length>=1&&p.art.layers.length<=100,'Each page needs 1–100 paper layers.');
      for(const layer of p.art.layers){
        if(layer.asset!=null){
          insist(typeof layer.asset==='string'&&s.assets&&Object.hasOwn(s.assets,layer.asset),`Layer references unknown asset "${String(layer.asset)}".`);
          if(layer.paths!=null)validatePaths(layer.paths,'Layer',0,40);
          if(layer.variants!=null){
            insist(Array.isArray(layer.variants)&&layer.variants.length<=12,'Layer variants must be an array of up to 12 names.');
            for(const vName of layer.variants)insist(typeof vName==='string'&&s.assets[layer.asset].variants&&Object.hasOwn(s.assets[layer.asset].variants,vName),`Unknown variant "${String(vName)}" for asset "${layer.asset}".`);
          }
          if(layer.overrides!=null){
            insist(isObj(layer.overrides),'Layer overrides must be a parts map.');
            const oNames=Object.keys(layer.overrides);insist(oNames.length<=30,'Layer overrides has too many parts.');
            for(const pName of oNames){
              insist(idPattern.test(pName),`Layer override part "${pName}" has an invalid name.`);
              validatePaths(layer.overrides[pName],`Layer override "${pName}"`,0,40);
            }
          }
          const resolvedCount=countResolvedAssetPaths(layer,s.assets);
          insist(resolvedCount>=1&&resolvedCount<=80,`Asset layer "${layer.id||layer.asset}" resolves to ${resolvedCount} paths (allowed 1–80).`);
        }else{
          insist(layer.variants==null&&layer.overrides==null,'Layer variants and overrides require an asset reference.');
          validatePaths(layer.paths,'Each layer',1,40);
        }
        for(const key of ['x','y','pivotX','pivotY','delay','sway','fromBeat','toBeat'])if(layer[key]!=null)insist(Number.isFinite(layer[key]),`Layer ${key} must be a number.`);
        if(layer.scale!=null)insist(Number.isFinite(layer.scale)&&layer.scale>=.05&&layer.scale<=4,'Layer scale must be within 0.05–4.');
        if(layer.rotate!=null)insist(Number.isFinite(layer.rotate)&&Math.abs(layer.rotate)<=2000,'Layer rotate must be finite and within range.');
        if(layer.flipX!=null)insist(typeof layer.flipX==='boolean','Layer flipX must be a boolean.');
        if(layer.poseGroup!=null)insist(typeof layer.poseGroup==='string'&&idPattern.test(layer.poseGroup),'Layer poseGroup must use 1–64 letters, digits, hyphens or underscores.');
        if(layer.parent!=null)insist(typeof layer.parent==='string'&&idPattern.test(layer.parent),'Layer parent must reference a valid layer id.');
        if(layer.sync!=null)insist(layer.sync==='page'||layer.sync==='speech','Layer sync must be page or speech.');
        if(layer.cue!=null)insist(typeof layer.cue==='string'&&idPattern.test(layer.cue),'Invalid layer cue id.');
        if(layer.sync==='speech')insist(layer.cue&&p.cues&&Object.hasOwn(p.cues,layer.cue),'Speech-synced layer must reference a page cue.');
        if(layer.cueAnchor!=null)insist(Number.isFinite(layer.cueAnchor)&&layer.cueAnchor>=0&&layer.cueAnchor<=30,'Layer cueAnchor must be within 0–30 seconds.');
        for(const key of ['fromTime','toTime'])if(layer[key]!=null)insist(Number.isFinite(layer[key])&&layer[key]>=0&&layer[key]<=30,'Pose times must be within 0–30 seconds.');
        if(layer.toTime!=null)insist(layer.toTime>(layer.fromTime??0),'Pose end must follow its start.');
        if(layer.fromBeat!=null)insist(layer.fromBeat>=0&&layer.fromBeat<n,'Layer fromBeat is outside this page.');
        if(layer.motion!=null){
          insist(Array.isArray(layer.motion)&&layer.motion.length>=2&&layer.motion.length<=16,'Motion needs 2–16 keyframes.');
          let previous=-1;
          for(const key of layer.motion){
            insist(Number.isFinite(key.t)&&key.t>=0&&key.t>previous&&key.t<=30,'Motion times must increase within 30 seconds.');previous=key.t;
            for(const name of ['scale','scaleX','scaleY'])if(key[name]!=null)insist(Number.isFinite(key[name])&&key[name]>=.05&&key[name]<=4,`Motion ${name} must be within 0.05–4.`);
            for(const name of ['skewX','skewY'])if(key[name]!=null)insist(Number.isFinite(key[name])&&Math.abs(key[name])<=45,`Motion ${name} must be within -45..45 degrees.`);
            if(key.ease!=null)insist(['smooth','linear','in','out','inOut','back','spring'].includes(key.ease),'Motion ease must be smooth, linear, in, out, inOut, back, or spring.');
            for(const name of ['x','y','rotate'])if(key[name]!=null)insist(Number.isFinite(key[name])&&Math.abs(key[name])<=2000,'Motion values must be finite and within range.');
          }
        }
      }
      const layerById=new Map<string,any>();
      for(const layer of p.art.layers)if(typeof layer.id==='string'&&layer.id)layerById.set(layer.id,layer);
      for(const layer of p.art.layers){
        if(layer.parent==null)continue;
        insist(layerById.has(layer.parent),`Layer parent "${layer.parent}" does not exist on this page.`);
        insist(layer.parent!==layer.id,'A layer cannot parent itself.');
        const seen=new Set([layer]);let cur=layerById.get(layer.parent);
        while(cur){insist(!seen.has(cur),'Layer parent references must not form a cycle.');seen.add(cur);cur=cur.parent?layerById.get(cur.parent):null;}
      }
    }
    insist(JSON.stringify(p).length<120000,`Page ${i+1} is too large.`);
  }
  insist(JSON.stringify(s).length<2000000,'The story package is too large.');
  // Keep only the supported declarative package. Drafts never run uploaded code.
  return {title:s.title,description:s.description,renderer:s.renderer,...(s.assets!=null?{assets:s.assets}:{}),pages:s.pages,narration:validNarration(s.narration)||VOICE};
}
export async function audioHash(language:string,passage:string,delivery='warm',narration:any=VOICE){
  const v=voiceFor(narration,language);
  const bytes=new TextEncoder().encode(JSON.stringify(delivery==='warm'?[v.voiceId,v.model,language,passage]:[v.voiceId,v.model,language,passage,delivery]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function passages(story:any){
  const list:any[]=[];
  for(let page=0;page<story.pages.length;page++)for(const language of ['en','vi'])for(let beat=0;beat<story.pages[page].passages[language].length;beat++){
    const value=story.pages[page].passages[language][beat];const delivery=story.pages[page].narrationDelivery?.[language]||'warm';list.push({page,beat,language,text:value,delivery,hash:await audioHash(language,value,delivery,story.narration)});
  }
  return list;
}
export async function auditStoryCues(story:any){
  const parts=await passages(story);
  const hashByKey=new Map(parts.map(p=>[`${p.page}:${p.beat}:${p.language}`,p.hash]));
  const cues:any[]=[];
  for(let page=0;page<story.pages.length;page++){
    const pageCues=story.pages[page].cues;
    if(!pageCues||typeof pageCues!=='object')continue;
    for(const [id,cue] of Object.entries<any>(pageCues)){
      const beat=Number.isInteger(cue.beat)?cue.beat:0;
      const status:Record<string,string>={};
      const expectedHash:Record<string,string>={};
      for(const lang of ['en','vi']){
        const current=hashByKey.get(`${page}:${beat}:${lang}`)||'';
        expectedHash[lang]=current;
        if(cue.clipHash?.[lang]&&cue.clipHash[lang]!==current)status[lang]='stale';
        else if(cue.verified?.[lang]===false)status[lang]='needs_reverify';
        else if(cue.verified?.[lang]===true)status[lang]='verified';
        else status[lang]='unverified';
      }
      cues.push({page:page+1,beat,id,at:cue.at,status,expectedHash,storedHash:cue.clipHash||null});
    }
  }
  const stale=cues.filter(c=>c.status.en==='stale'||c.status.vi==='stale'||c.status.en==='needs_reverify'||c.status.vi==='needs_reverify');
  const unverified=cues.filter(c=>!stale.includes(c)&&(c.status.en==='unverified'||c.status.vi==='unverified'));
  const verified=cues.filter(c=>c.status.en==='verified'&&c.status.vi==='verified');
  const cueCount=cues.length;
  const status=cueCount===0?'absent':stale.length>0?'stale':unverified.length>0?'unverified':'verified';
  return {cues,stale,unverified,verified,cueCount,status,allFresh:cueCount>0&&stale.length===0&&unverified.length===0};
}
export function findPhraseStartTime(alignment:any,phrase:string){
  if(!alignment||!Array.isArray(alignment.characters)||!Array.isArray(alignment.character_start_times_seconds))return null;
  const target=String(phrase||'').trim().toLowerCase().replace(/\s+/g,' ');
  if(!target)return null;
  const chars=alignment.characters,times=alignment.character_start_times_seconds;
  if(chars.length!==times.length||!chars.length)return null;
  // Normalize text while mapping each normalized index back to its original character index, skipping leading [delivery] tag.
  let norm='',map:number[]=[];
  let i=0;
  if(chars[0]==='['){const close=chars.indexOf(']');if(close>0&&close<24){i=close+1;while(i<chars.length&&/\s/.test(chars[i]))i++;}}
  let prevSpace=true;
  for(;i<chars.length;i++){
    const ch=String(chars[i]||'').toLowerCase();
    if(/\s/.test(ch)){if(!prevSpace){norm+=' ';map.push(i);prevSpace=true;}}
    else{norm+=ch;map.push(i);prevSpace=false;}
  }
  const idx=norm.indexOf(target);
  if(idx<0)return null;
  const t=times[map[idx]];
  return Number.isFinite(t)&&t>=0&&t<=30?Math.round(t*1000)/1000:null;
}
