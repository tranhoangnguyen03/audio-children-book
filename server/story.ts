export const VOICE={gender:'female',provider:'GenVoice',model:'eleven_v4_turbo',voice:'Jessica / Miu',voiceId:'cgSgspJ2msm6clMCkdW9',voices:{en:{voice:'Jessica',voiceId:'cgSgspJ2msm6clMCkdW9',model:'eleven_v4_turbo',provider:'elevenlabs'},vi:{voice:'Miu',voiceId:'vYnMuinClqfOOpN98jlU',model:'eleven_v4_turbo',provider:'elevenlabs'}}};
const voiceOk=(v:any)=>v&&typeof v==='object'&&typeof v.voiceId==='string'&&/^[a-zA-Z0-9_-]{4,64}$/.test(v.voiceId)&&typeof v.model==='string'&&/^[a-zA-Z0-9._-]{2,64}$/.test(v.model);
function validNarration(n:any){
  if(!voiceOk(n))return null;
  const out:any={gender:typeof n.gender==='string'?n.gender:'female',provider:typeof n.provider==='string'?n.provider:'GenVoice',model:n.model,voice:typeof n.voice==='string'?n.voice:VOICE.voice,voiceId:n.voiceId};
  if(voiceOk(n.voices?.en)&&voiceOk(n.voices?.vi)){
    out.voices={
      en:{voice:typeof n.voices.en.voice==='string'?n.voices.en.voice:'Jessica',voiceId:n.voices.en.voiceId,model:n.voices.en.model,provider:typeof n.voices.en.provider==='string'?n.voices.en.provider:'elevenlabs'},
      vi:{voice:typeof n.voices.vi.voice==='string'?n.voices.vi.voice:'Miu',voiceId:n.voices.vi.voiceId,model:n.voices.vi.model,provider:typeof n.voices.vi.provider==='string'?n.voices.vi.provider:'elevenlabs'}
    };
  }
  return out;
}
export function voiceFor(narration:any,language:string){
  const perLang=narration?.voices?.[language];
  if(voiceOk(perLang))return {voiceId:perLang.voiceId,model:perLang.model,provider:typeof perLang.provider==='string'?perLang.provider:'elevenlabs'};
  if(voiceOk(narration))return {voiceId:narration.voiceId,model:narration.model,provider:'elevenlabs'};
  return (VOICE.voices as any)[language]||VOICE.voices.en;
}
export class Problem extends Error {constructor(public status:number,message:string){super(message);}}
export function insist(ok:unknown,message:string,status=400):asserts ok {if(!ok)throw new Problem(status,message);}
export function text(value:any,name:string,max=12000){insist(typeof value==='string'&&value.trim().length>0&&value.length<=max,`${name} must contain 1–${max} characters.`);return value.trim();}
function bilingual(value:any,name:string){insist(value&&typeof value==='object',`${name} needs English and Vietnamese.`);for(const lang of ['en','vi'])text(value[lang],`${name}.${lang}`);}
export function validateStory(s:any){
  insist(s&&typeof s==='object','A story object is required.');bilingual(s.title,'title');bilingual(s.description,'description');
  insist(Array.isArray(s.pages)&&s.pages.length>=1&&s.pages.length<=24,'Use 1–24 pages.');
  insist(s.renderer==='paper-layers'||s.renderer==='little-red','Choose paper-layers or the existing little-red renderer.');
  if(s.renderer==='little-red')insist(s.pages.length===7,'The existing Little Red scene has seven pages.');
  for(const [i,p] of s.pages.entries()){
    bilingual(p.title,`Page ${i+1} title`);
    if(p.narrationDelivery)insist(Object.keys(p.narrationDelivery).every(k=>['en','vi'].includes(k))&&Object.values(p.narrationDelivery).every(v=>['warm','calm','cheerful'].includes(String(v))),'Invalid narration delivery.');
    const n=p.passages?.en?.length;insist(n>=1&&n<=8&&p.passages?.vi?.length===n,`Page ${i+1}: match English and Vietnamese passage counts (1–8).`);
    for(const lang of ['en','vi']){p.passages[lang].forEach((v:any)=>text(v,'Passage',2000));insist(Array.isArray(p.actions?.[lang])&&p.actions[lang].length===n-1,'Provide one action label for each reveal.');p.actions[lang].forEach((v:any)=>text(v,'Action',100));}
    if(p.hotspot!=null)insist(Array.isArray(p.hotspot)&&p.hotspot.length===4&&p.hotspot.every((v:any)=>Number.isFinite(v)&&v>=0&&v<=100),'Hotspots use four percentages.');
    if(s.renderer==='paper-layers'){
      insist(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(p.art?.background),'Each page needs a background hex colour.');
      insist(Array.isArray(p.art?.layers)&&p.art.layers.length>=1&&p.art.layers.length<=100,'Each page needs 1–100 paper layers.');
      for(const layer of p.art.layers){
        insist(Array.isArray(layer.paths)&&layer.paths.length>=1&&layer.paths.length<=40,'Each layer needs 1–40 paths.');
        for(const path of layer.paths){text(path.d,'Path',8000);insist(/^[MmZzLlHhVvCcSsQqTtAa0-9.,eE+\s-]+$/.test(path.d),'Use SVG path commands and numbers only.');insist(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(path.fill),'Path fill must be a hex colour.');}
        for(const key of ['x','y','pivotX','pivotY','delay','sway','fromBeat','toBeat'])if(layer[key]!=null)insist(Number.isFinite(layer[key]),`Layer ${key} must be a number.`);
        if(layer.poseGroup!=null)insist(typeof layer.poseGroup==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(layer.poseGroup),'Layer poseGroup must use 1–64 letters, digits, hyphens or underscores.');
        for(const key of ['fromTime','toTime'])if(layer[key]!=null)insist(Number.isFinite(layer[key])&&layer[key]>=0&&layer[key]<=30,'Pose times must be within 0–30 seconds.');
        if(layer.toTime!=null)insist(layer.toTime>(layer.fromTime??0),'Pose end must follow its start.');
        if(layer.fromBeat!=null)insist(layer.fromBeat>=0&&layer.fromBeat<n,'Layer fromBeat is outside this page.');
        if(layer.motion!=null){
          insist(Array.isArray(layer.motion)&&layer.motion.length>=2&&layer.motion.length<=16,'Motion needs 2–16 keyframes.');
          let previous=-1;
          for(const key of layer.motion){
            insist(Number.isFinite(key.t)&&key.t>=0&&key.t>previous&&key.t<=30,'Motion times must increase within 30 seconds.');previous=key.t;
            if(key.scale!=null)insist(Number.isFinite(key.scale)&&key.scale>=.05&&key.scale<=4,'Motion scale must be within 0.05–4.');
            for(const name of ['x','y','rotate'])if(key[name]!=null)insist(Number.isFinite(key[name])&&Math.abs(key[name])<=2000,'Motion values must be finite and within range.');
          }
        }
      }
    }
    insist(JSON.stringify(p).length<120000,`Page ${i+1} is too large.`);
  }
  insist(JSON.stringify(s).length<2000000,'The story package is too large.');
  // Keep only the supported declarative package. Drafts never run uploaded code.
  return {title:s.title,description:s.description,renderer:s.renderer,pages:s.pages,narration:validNarration(s.narration)||VOICE};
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
