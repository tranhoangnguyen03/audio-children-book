let cachedGrain=null;
function grainCanvas(){
 if(typeof window!=='undefined'&&cachedGrain)return cachedGrain;
 const grain=document.createElement('canvas');grain.width=grain.height=128;const g=grain.getContext('2d');let seed=691;
 for(let i=0;i<2200;i++){seed=(seed*16807)%2147483647;const x=seed%128;seed=(seed*16807)%2147483647;g.fillStyle=i%2?'#ffffff12':'#3529190b';g.fillRect(x,seed%128,1,1);}
 if(typeof window!=='undefined')cachedGrain=grain;
 return grain;
}
export function createScene(canvas,options={}){
 const c=canvas.getContext('2d');const reduced=options.still||(!options.inspectMotion&&matchMedia('(prefers-reduced-motion: reduce)').matches);
 const story=options.story;let lastPage=-1,lastBeat=-1,changedAt=0,previousBeat=-1,lastEnteredAt=-1,lastActionAt=-1,lastTime=-1,settled=false;
 let beatEnteredAt={};
 const cached=new Map();
 const texture=c.createPattern(grainCanvas(),'repeat');
 function ease(t){return t>=1?1:1-Math.exp(-7*t)*Math.cos(7*t);}
 return {render({page,beat,time,enteredAt,actionAt}){
  if(!options.inspectMotion&&!options.still&&settled&&lastPage===page&&lastBeat===beat&&lastEnteredAt===enteredAt&&lastActionAt===actionAt&&time>=lastTime)return;
  if(lastPage!==page||lastBeat!==beat||lastEnteredAt!==enteredAt||lastActionAt!==actionAt||time<lastTime)settled=false;
  const pageOrEntryChanged=lastPage!==page||lastEnteredAt!==enteredAt;
  const beatOrActionChanged=lastBeat!==beat||lastActionAt!==actionAt;
  lastEnteredAt=enteredAt;lastActionAt=actionAt;lastTime=time;
  if(pageOrEntryChanged){lastPage=page;lastBeat=beat;previousBeat=-1;changedAt=beat>0?actionAt:enteredAt;beatEnteredAt={0:enteredAt,[beat]:beat>0?actionAt:enteredAt};}
  else if(beatOrActionChanged){if(lastBeat!==beat)previousBeat=lastBeat;lastBeat=beat;changedAt=actionAt;beatEnteredAt[beat]=actionAt;}
  const art=story.pages[page].art;c.clearRect(0,0,1000,850);c.fillStyle=art.background;c.fillRect(0,0,1000,850);
  let isSettled=true;
  const entries=[];const winners=new Map();const slots=new Map();
  for(const [i,layer] of art.layers.entries()){
   const fromBeat=layer.fromBeat??0;
   const shown=beat>=fromBeat&&beat<=(layer.toBeat??99);
   const startAt=beatEnteredAt[fromBeat]??(fromBeat>0?changedAt:enteredAt);
   const localSeconds=reduced?30:Math.max(0,(time-startAt)/1000);
   const phaseIn=layer.fromTime==null||layer.fromTime===0?1:Math.max(0,Math.min(1,(localSeconds-layer.fromTime)/.18));
   const phaseOut=layer.toTime==null?1:Math.max(0,Math.min(1,(layer.toTime+.18-localSeconds)/.18));
   const phaseAlpha=phaseIn*phaseOut;
   const elapsed=time-startAt-(layer.delay??i*24);
   if(!reduced){
    if(!shown){if(time-changedAt<=650)isSettled=false;}
    else{
     if((layer.sway||0)!==0||elapsed<850||(layer.fromTime>0&&localSeconds<layer.fromTime+.18)||(layer.toTime!=null&&localSeconds<layer.toTime+.18)||(layer.motion?.length&&localSeconds<layer.motion[layer.motion.length-1].t))isSettled=false;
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
   entries.push({i,layer,fromBeat,fromTime,shown,localSeconds,phaseOut,phaseAlpha,elapsed,group});
  }
  for(const entry of entries){
   const {i,layer,fromBeat,fromTime,shown,localSeconds,phaseOut,phaseAlpha,elapsed,group}=entry;
   if(phaseAlpha===0)continue;
   let effectiveAlpha=phaseAlpha;
   if(group&&winners.has(group)){
    if(!shown)continue;
    const win=winners.get(group);
    if(fromBeat!==win.fromBeat||fromTime!==win.fromTime)continue;
    if(slots.get(group).size>1)effectiveAlpha=phaseOut;
   }
   const wasShown=previousBeat>=0&&previousBeat>=fromBeat&&previousBeat<=(layer.toBeat??99);
   const open=!shown&&!wasShown?0:reduced?(shown?1:0):shown?ease(Math.max(0,Math.min(1,elapsed/850))):1-ease(Math.max(0,Math.min(1,(time-changedAt)/600)));
   if(!shown&&(time-changedAt>650||reduced))continue;
   const paths=layer.paths.map(p=>{if(!cached.has(p.d))cached.set(p.d,new Path2D(p.d));return [cached.get(p.d),p.fill];});
   let mx=0,my=0,angle=0,scale=1;
   if(layer.motion?.length){
    const keys=layer.motion;
    const seconds=localSeconds;
    let a=keys[0],b=a;
    for(const key of keys){if(key.t<=seconds)a=key;else{b=key;break;}b=a;}
    const raw=a===b?0:Math.max(0,Math.min(1,(seconds-a.t)/(b.t-a.t)));
    const f=raw*raw*(3-2*raw);
    mx=(a.x||0)+((b.x||0)-(a.x||0))*f;my=(a.y||0)+((b.y||0)-(a.y||0))*f;
    scale=(a.scale??1)+((b.scale??1)-(a.scale??1))*f;
    angle=((a.rotate||0)+((b.rotate||0)-(a.rotate||0))*f)*Math.PI/180;
   }
   c.save();c.globalAlpha=effectiveAlpha;c.translate((layer.x||0)+mx,(layer.y||0)+my);const px=layer.pivotX??0,py=layer.pivotY??0;c.translate(px,py);c.rotate(angle);c.scale(scale,scale*Math.max(.015,open));
   if(!reduced)c.rotate(Math.sin(time/2200+i)*((layer.sway||0)*Math.PI/180)*Math.max(0,open));c.translate(-px,-py);
   for(const [path,fill] of paths){c.shadowColor='#41321f32';c.shadowBlur=6;c.shadowOffsetX=4;c.shadowOffsetY=5;c.fillStyle=fill;c.fill(path);c.shadowColor='transparent';c.lineWidth=1.3;c.strokeStyle='#382e252e';c.stroke(path);}
   c.restore();
  }
  c.fillStyle=texture;c.fillRect(0,0,1000,850);
  settled=reduced||isSettled;
 }};
}
