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
 const cached=new Map();
 const texture=c.createPattern(grainCanvas(),'repeat');
 function ease(t){return t>=1?1:1-Math.exp(-7*t)*Math.cos(7*t);}
 return {render({page,beat,time,enteredAt,actionAt}){
  if(!options.inspectMotion&&!options.still&&settled&&lastPage===page&&lastBeat===beat&&lastEnteredAt===enteredAt&&lastActionAt===actionAt&&time>=lastTime)return;
  if(lastPage!==page||lastBeat!==beat||lastEnteredAt!==enteredAt||lastActionAt!==actionAt||time<lastTime)settled=false;
  lastEnteredAt=enteredAt;lastActionAt=actionAt;lastTime=time;
  if(lastPage!==page){lastPage=page;lastBeat=beat;previousBeat=-1;changedAt=enteredAt;}
  if(lastBeat!==beat){previousBeat=lastBeat;lastBeat=beat;changedAt=actionAt;}
  const art=story.pages[page].art;c.clearRect(0,0,1000,850);c.fillStyle=art.background;c.fillRect(0,0,1000,850);
  let isSettled=true;
  for(const [i,layer] of art.layers.entries()){
   const shown=beat>=(layer.fromBeat??0)&&beat<=(layer.toBeat??99);
   const reveal=layer.fromBeat!=null&&layer.fromBeat>0||layer.toBeat!=null;
   const localSeconds=reduced?30:Math.max(0,(time-(reveal?changedAt:enteredAt))/1000);
   const phaseIn=layer.fromTime==null||layer.fromTime===0?1:Math.max(0,Math.min(1,(localSeconds-layer.fromTime)/.18));
   const phaseOut=layer.toTime==null?1:Math.max(0,Math.min(1,(layer.toTime+.18-localSeconds)/.18));
   const phaseAlpha=phaseIn*phaseOut;
   if(!reduced){
    if(!shown){if(time-changedAt<=650)isSettled=false;}
    else{
     const elapsedCheck=time-(reveal?changedAt:enteredAt)-(layer.delay??i*24);
     if((layer.sway||0)!==0||elapsedCheck<850||(layer.fromTime>0&&localSeconds<layer.fromTime+.18)||(layer.toTime!=null&&localSeconds<layer.toTime+.18)||(layer.motion?.length&&localSeconds<layer.motion[layer.motion.length-1].t))isSettled=false;
    }
   }
   if(phaseAlpha===0)continue;
   const elapsed=time-(reveal?changedAt:enteredAt)-(layer.delay??i*24);
   const wasShown=previousBeat>=0&&previousBeat>=(layer.fromBeat??0)&&previousBeat<=(layer.toBeat??99);
   const open=!shown&&!wasShown?0:reduced?(shown?1:0):shown?ease(Math.max(0,Math.min(1,elapsed/850))):1-ease(Math.max(0,Math.min(1,(time-changedAt)/600)));
   if(!shown&&(time-changedAt>650||reduced))continue;
   const paths=layer.paths.map(p=>{if(!cached.has(p.d))cached.set(p.d,new Path2D(p.d));return [cached.get(p.d),p.fill];});
   let mx=0,my=0,angle=0,scale=1;
   if(layer.motion?.length){
    const keys=layer.motion;
    const seconds=reduced?keys[keys.length-1].t:Math.max(0,(time-(reveal?changedAt:enteredAt))/1000);
    let a=keys[0],b=a;
    for(const key of keys){if(key.t<=seconds)a=key;else{b=key;break;}b=a;}
    const raw=a===b?0:Math.max(0,Math.min(1,(seconds-a.t)/(b.t-a.t)));
    const f=raw*raw*(3-2*raw);
    mx=(a.x||0)+((b.x||0)-(a.x||0))*f;my=(a.y||0)+((b.y||0)-(a.y||0))*f;
    scale=(a.scale??1)+((b.scale??1)-(a.scale??1))*f;
    angle=((a.rotate||0)+((b.rotate||0)-(a.rotate||0))*f)*Math.PI/180;
   }
   c.save();c.globalAlpha=phaseAlpha;c.translate((layer.x||0)+mx,(layer.y||0)+my);const px=layer.pivotX??0,py=layer.pivotY??0;c.translate(px,py);c.rotate(angle);c.scale(scale,scale*Math.max(.015,open));
   if(!reduced)c.rotate(Math.sin(time/2200+i)*((layer.sway||0)*Math.PI/180)*Math.max(0,open));c.translate(-px,-py);
   for(const [path,fill] of paths){c.shadowColor='#41321f32';c.shadowBlur=6;c.shadowOffsetX=4;c.shadowOffsetY=5;c.fillStyle=fill;c.fill(path);c.shadowColor='transparent';c.lineWidth=1.3;c.strokeStyle='#382e252e';c.stroke(path);}
   c.restore();
  }
  c.fillStyle=texture;c.fillRect(0,0,1000,850);
  settled=reduced||isSettled;
 }};
}
