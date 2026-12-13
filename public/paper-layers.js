import {resolveCueTiming} from './scene-clock.js';

let cachedGrain=null;
const EASING={
 smooth:t=>t*t*(3-2*t),
 linear:t=>t,
 in:t=>t*t*t,
 out:t=>1-(1-t)*(1-t)*(1-t),
 inOut:t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,
 back:t=>{const u=t-1;return 1+2.70158*u*u*u+1.70158*u*u;},
 spring:t=>t>=1?1:1-Math.exp(-6*t)*Math.cos(t*Math.PI*2.5)
};
function grainCanvas(){
 if(typeof window!=='undefined'&&cachedGrain)return cachedGrain;
 const grain=document.createElement('canvas');grain.width=grain.height=128;const g=grain.getContext('2d');let seed=691;
 for(let i=0;i<2200;i++){seed=(seed*16807)%2147483647;const x=seed%128;seed=(seed*16807)%2147483647;g.fillStyle=i%2?'#ffffff12':'#3529190b';g.fillRect(x,seed%128,1,1);}
 if(typeof window!=='undefined')cachedGrain=grain;
 return grain;
}
export function resolveLayerPaths(layer,assets){
 if(!layer.asset)return layer.paths||[];
 const def=assets?.[layer.asset];
 if(!def)return layer.paths||[];
 const merged=new Map();
 if(def.parts)for(const [k,v] of Object.entries(def.parts))merged.set(k,v);
 if(Array.isArray(layer.variants)&&def.variants){
  for(const name of layer.variants){
   const patch=def.variants[name];
   if(patch)for(const [k,v] of Object.entries(patch))merged.set(k,v);
  }
 }
 if(layer.overrides)for(const [k,v] of Object.entries(layer.overrides))merged.set(k,v);
 const out=[];
 for(const list of merged.values())if(Array.isArray(list))for(const p of list)out.push(p);
 if(Array.isArray(layer.paths))for(const p of layer.paths)out.push(p);
 return out;
}
function applyLocalTransform(c,t){
 c.translate(t.tx,t.ty);
 c.translate(t.px,t.py);
 if(t.angle)c.rotate(t.angle);
 if((t.skewX||t.skewY)&&typeof c.transform==='function')c.transform(1,Math.tan(t.skewY),Math.tan(t.skewX),1,0,0);
 c.scale(t.sx,t.sy);
 if(t.swayAngle)c.rotate(t.swayAngle);
 c.translate(-t.px,-t.py);
}
export function createScene(canvas,options={}){
 const c=canvas.getContext('2d');
 const mql=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
 const story=options.story;
 let lastPage=-1,lastBeat=-1,changedAt=0,previousBeat=-1,lastEnteredAt=-1,lastActionAt=-1,lastTime=-1,settled=false;
 let lastClockSig='';
 let beatEnteredAt={};
 const cached=new Map();
 const texture=c.createPattern(grainCanvas(),'repeat');
 function ease(t){return t>=1?1:1-Math.exp(-7*t)*Math.cos(7*t);}
 return {render(state){
  const {page,beat,time,enteredAt,actionAt,reduced:reducedOverride}=state;
  const reduced=Boolean(options.still||options.reducedMotion||(!options.inspectMotion&&(typeof state.reducedMotion==='boolean'?state.reducedMotion:typeof reducedOverride==='boolean'?reducedOverride:mql?.matches)));
  const clockSig=[
   state.speechState||'',
   state.speechActive?'1':'0',
   Number.isFinite(state.speechTime)?state.speechTime.toFixed(4):'',
   state.language||'',
   state.timingMode||'',
   reduced?'1':'0',
   state.cueOffsetMs?.en||0,
   state.cueOffsetMs?.vi||0
  ].join('|');
  if(!options.inspectMotion&&!options.still&&settled&&lastPage===page&&lastBeat===beat&&lastEnteredAt===enteredAt&&lastActionAt===actionAt&&lastClockSig===clockSig&&time>=lastTime)return;
  if(lastPage!==page||lastBeat!==beat||lastEnteredAt!==enteredAt||lastActionAt!==actionAt||lastClockSig!==clockSig||time<lastTime)settled=false;
  const pageOrEntryChanged=lastPage!==page||lastEnteredAt!==enteredAt;
  const beatOrActionChanged=lastBeat!==beat||lastActionAt!==actionAt;
  lastEnteredAt=enteredAt;lastActionAt=actionAt;lastTime=time;lastClockSig=clockSig;
  if(pageOrEntryChanged){lastPage=page;lastBeat=beat;previousBeat=-1;changedAt=beat>0?actionAt:enteredAt;beatEnteredAt={0:enteredAt,[beat]:beat>0?actionAt:enteredAt};}
  else if(beatOrActionChanged){if(lastBeat!==beat)previousBeat=lastBeat;lastBeat=beat;changedAt=actionAt;beatEnteredAt[beat]=actionAt;}
  const pageObj=story.pages[page];
  const art=pageObj.art;c.clearRect(0,0,1000,850);c.fillStyle=art.background;c.fillRect(0,0,1000,850);
  let isSettled=true;
  const entries=[];const winners=new Map();const slots=new Map();const byId=new Map();
  for(const [i,layer] of art.layers.entries()){
   const fromBeat=layer.fromBeat??0;
   const shown=beat>=fromBeat&&beat<=(layer.toBeat??99);
   const startAt=beatEnteredAt[fromBeat]??(fromBeat>0?changedAt:enteredAt);
   const beatLocalSeconds=reduced?30:Math.max(0,(time-startAt)/1000);
   const cueInfo=resolveCueTiming(pageObj,layer,state,beatLocalSeconds);
   const localSeconds=reduced?30:cueInfo.localSeconds;
   const phaseIn=layer.fromTime==null||layer.fromTime===0?1:Math.max(0,Math.min(1,(localSeconds-layer.fromTime)/.18));
   const phaseOut=layer.toTime==null?1:Math.max(0,Math.min(1,(layer.toTime+.18-localSeconds)/.18));
   const phaseAlpha=phaseIn*phaseOut;
   const elapsed=time-startAt-(layer.delay??i*24);
   if(!reduced){
    if(!shown){if(time-changedAt<=650)isSettled=false;}
    else{
     if(
      (layer.sway||0)!==0||
      elapsed<850||
      (cueInfo.drivenBy==='speech'&&(cueInfo.waiting||state.speechState==='playing'))||
      (layer.fromTime>0&&localSeconds<layer.fromTime+.18)||
      (layer.toTime!=null&&localSeconds<layer.toTime+.18)||
      (layer.motion?.length&&localSeconds<layer.motion[layer.motion.length-1].t)
     )isSettled=false;
    }
   }
   const group=typeof layer.poseGroup==='string'&&layer.poseGroup?layer.poseGroup:'';
   const fromTime=layer.fromTime??0;
   if(group){
    let groupSlots=slots.get(group);if(!groupSlots){groupSlots=new Set();slots.set(group,groupSlots);}
    groupSlots.add(fromBeat+'\0'+fromTime);
    if(shown&&phaseAlpha>0){
     const cur=winners.get(group);
     if(!cur||fromBeat>cur.fromBeat||(fromBeat===cur.fromBeat&&fromTime>cur.fromTime))winners.set(group,{fromBeat,fromTime});
    }
   }
   const entry={i,layer,fromBeat,fromTime,shown,localSeconds,phaseOut,phaseAlpha,elapsed,group,visible:false,effectiveAlpha:0,local:null};
   entries.push(entry);
   if(typeof layer.id==='string'&&layer.id)byId.set(layer.id,entry);
  }
  const hasEarlierSlot=new Map();
  for(const [group,groupSlots] of slots.entries()){
   const parsed=[...groupSlots].map(s=>{const [b,t]=s.split('\0').map(Number);return {b,t};});
   hasEarlierSlot.set(group,parsed);
  }
  for(const entry of entries){
   const {i,layer,fromBeat,fromTime,shown,localSeconds,phaseOut,phaseAlpha,elapsed,group}=entry;
   if(phaseAlpha===0)continue;
   let effectiveAlpha=phaseAlpha;
   let continuousHandoff=false;
   if(group&&winners.has(group)){
    if(!shown)continue;
    const win=winners.get(group);
    if(fromBeat!==win.fromBeat||fromTime!==win.fromTime)continue;
    if(slots.get(group).size>1){
     effectiveAlpha=phaseOut;
     const parsed=hasEarlierSlot.get(group);
     if(parsed&&parsed.some(s=>s.b<fromBeat||(s.b===fromBeat&&s.t<fromTime)))continuousHandoff=true;
    }
   }
   const wasShown=previousBeat>=0&&previousBeat>=fromBeat&&previousBeat<=(layer.toBeat??99);
   if(!shown&&(time-changedAt>650||reduced))continue;
   const parentEntry=typeof layer.parent==='string'&&layer.parent?byId.get(layer.parent):null;
   const inheritsOpen=Boolean(parentEntry&&parentEntry.fromBeat===fromBeat&&parentEntry.fromTime===fromTime);
   const open=continuousHandoff||inheritsOpen?1:!shown&&!wasShown?0:reduced?(shown?1:0):shown?ease(Math.max(0,Math.min(1,elapsed/850))):1-ease(Math.max(0,Math.min(1,(time-changedAt)/600)));
   let mx=0,my=0,angle=0,sx=1,sy=1,skewX=0,skewY=0;
   if(layer.motion?.length){
    const keys=layer.motion;
    const seconds=localSeconds;
    let a=keys[0],b=a;
    for(const key of keys){if(key.t<=seconds)a=key;else{b=key;break;}b=a;}
    const raw=a===b?0:Math.max(0,Math.min(1,(seconds-a.t)/(b.t-a.t)));
    const f=a===b?0:(EASING[b.ease]||EASING.smooth)(raw);
    const as=a.scale??1,bs=b.scale??1;
    const asx=as*(a.scaleX??1),bsx=bs*(b.scaleX??1);
    const asy=as*(a.scaleY??1),bsy=bs*(b.scaleY??1);
    mx=(a.x||0)+((b.x||0)-(a.x||0))*f;my=(a.y||0)+((b.y||0)-(a.y||0))*f;
    sx=Math.max(.015,asx+(bsx-asx)*f);
    sy=Math.max(.015,asy+(bsy-asy)*f);
    angle=((a.rotate||0)+((b.rotate||0)-(a.rotate||0))*f)*Math.PI/180;
    skewX=((a.skewX||0)+((b.skewX||0)-(a.skewX||0))*f)*Math.PI/180;
    skewY=((a.skewY||0)+((b.skewY||0)-(a.skewY||0))*f)*Math.PI/180;
   }
   const baseScale=layer.scale??1,flip=layer.flipX?-1:1,baseAngle=(layer.rotate||0)*Math.PI/180;
   entry.visible=true;
   entry.effectiveAlpha=effectiveAlpha;
   entry.local={
    tx:(layer.x||0)+mx,
    ty:(layer.y||0)+my,
    px:layer.pivotX??0,
    py:layer.pivotY??0,
    angle:baseAngle+angle,
    skewX,
    skewY,
    sx:flip*Math.max(.015,baseScale*sx),
    sy:Math.max(.015,baseScale*sy)*Math.max(.015,open),
    swayAngle:!reduced?Math.sin(time/2200+i)*((layer.sway||0)*Math.PI/180)*Math.max(0,open):0
   };
  }
  for(const entry of entries){
   if(!entry.visible)continue;
   const chain=[];const seen=new Set();let cur=entry;let ok=true;
   while(cur){
    if(seen.has(cur)){ok=false;break;}
    seen.add(cur);
    if(!cur.visible||cur.effectiveAlpha===0){ok=false;break;}
    chain.push(cur);
    const pid=cur.layer.parent;
    if(typeof pid==='string'&&pid){
     const p=byId.get(pid);
     if(!p){ok=false;break;}
     cur=p;
    }else cur=null;
   }
   if(!ok)continue;
   chain.reverse();
   let alpha=1;
   for(const node of chain)alpha*=node.effectiveAlpha;
   if(alpha<=0)continue;
   const paths=resolveLayerPaths(entry.layer,story.assets).map(p=>{if(!cached.has(p.d))cached.set(p.d,new Path2D(p.d));return [cached.get(p.d),p.fill];});
   c.save();c.globalAlpha=alpha;
   for(const node of chain)applyLocalTransform(c,node.local);
   for(const [path,fill] of paths){c.shadowColor='#41321f32';c.shadowBlur=6;c.shadowOffsetX=4;c.shadowOffsetY=5;c.fillStyle=fill;c.fill(path);c.shadowColor='transparent';c.lineWidth=1.3;c.strokeStyle='#382e252e';c.stroke(path);}
   c.restore();
  }
  c.fillStyle=texture;c.fillRect(0,0,1000,850);
  settled=reduced||isSettled;
 }};
}
