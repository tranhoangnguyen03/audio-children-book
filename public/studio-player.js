import {loadPreview,preferredLanguage} from './preferences.js';
import {createSceneClock} from './scene-clock.js';

// A story player owns only its canvas and controls; it never navigates the workspace.
export function mountStudioPlayer(root,{versionId,version,startPage,count=2,audioReady=true,onPageChange=()=>{},onUnauthorized=()=>{}}){
 let disposed=false,frame=0,scene,story,page=startPage,beat=0,language=preferredLanguage();
 const clock=createSceneClock({page:startPage,beat:0,language,readAloud:false});
 const $=id=>root.querySelector('[data-player="'+id+'"]');
 root.innerHTML=`<div class="player-toolbar"><div data-player="pages" class="player-pages" role="group" aria-label="Preview page"></div><div class="player-language" role="group" aria-label="Preview language"><button data-player="en" lang="en">English</button><button data-player="vi" lang="vi">Tiếng Việt</button></div></div><p data-player="status" class="help" role="status">Loading preview…</p><div class="player-scene"><canvas data-player="canvas" width="1000" height="850" role="img" aria-label="Story illustration"></canvas></div><div class="player-caption"><h2 data-player="title"></h2><p data-player="words" aria-live="polite"></p></div><div class="player-controls"><button data-player="replay" class="secondary" disabled>Replay page</button><span data-player="beat" class="help"></span><button data-player="next" class="primary" disabled>Next moment</button></div><div class="player-audio"><span>Narration</span><audio data-player="audio" controls preload="none" aria-label="Preview narration"></audio><span data-player="audio-note" class="help"></span></div>`;
 const audio=$('audio');
 clock.attachAudio(audio);
 function show({resumeAudio=false}={}){
  const p=story.pages[page],passages=p.passages[language];
  $('title').textContent=p.title[language];$('words').textContent=passages[beat];
  $('canvas').setAttribute('aria-label',p.title[language]);$('beat').textContent='Moment '+(beat+1)+' of '+passages.length;
  $('en').setAttribute('aria-pressed',String(language==='en'));$('vi').setAttribute('aria-pressed',String(language==='vi'));
  root.querySelectorAll('[data-page-choice]').forEach(el=>el.setAttribute('aria-pressed',String(Number(el.dataset.pageChoice)===page)));
  const last=beat===passages.length-1;
  $('next').textContent=last?(page<Math.min(startPage+count,story.pages.length)-1?'Next page':'Preview complete'):(p.actions?.[language]?.[beat]||'Next moment');
  $('next').disabled=last&&page===Math.min(startPage+count,story.pages.length)-1;
  $('replay').disabled=false;
  audio.pause();audio.removeAttribute('src');
  const clip=story.audioFiles?.[language+'-'+page+'-'+beat];
  if(clip&&audioReady){
   audio.src=clip;audio.hidden=false;$('audio-note').textContent='';
   audio.load();
   if(resumeAudio){clock.setReadAloud(true);clock.replayPassage();audio.play().catch(()=>clock.setSpeechProgress({state:'error'}));}
  }else{
   audio.hidden=true;$('audio-note').textContent='Not prepared yet. You can still review the scene.';
   clock.setReadAloud(false);
  }
  $('status').hidden=true;
 }
 function go(p,b=0){
  const wasPlaying=!audio.paused&&!audio.ended;
  const pageChanged=p!==page;
  page=p;onPageChange(p);beat=b;
  if(pageChanged||b===0){clock.setReadAloud(wasPlaying);clock.goToPage(p,b);}
  else{clock.setReadAloud(wasPlaying);clock.triggerReveal(b);}
  show({resumeAudio:wasPlaying});
 }
 function switchLanguage(next){
  if(language===next)return;
  const wasPlaying=!audio.paused&&!audio.ended;
  language=next;
  clock.setLanguage(language,{restartSpeech:wasPlaying});
  if(story)show({resumeAudio:wasPlaying});
 }
 function draw(time){if(disposed)return;scene.render(clock.snapshot(time));frame=requestAnimationFrame(draw);}
 $('en').onclick=()=>switchLanguage('en');$('vi').onclick=()=>switchLanguage('vi');
 $('replay').onclick=()=>{
  const wasPlaying=!audio.paused&&!audio.ended;
  beat=0;clock.setReadAloud(wasPlaying);clock.replayPage();show({resumeAudio:wasPlaying});
 };
 $('next').onclick=()=>{if(beat<story.pages[page].passages[language].length-1)go(page,beat+1);else if(page<Math.min(startPage+count,story.pages.length)-1)go(page+1);};
 audio.onerror=()=>{clock.setSpeechProgress({state:'error'});$('audio-note').textContent='This recording is not ready. Finish narration to listen.';fetch('/api/me').then(r=>{if(r.status===401&&!disposed)onUnauthorized();}).catch(()=>{});};
 const load=version?.story&&version?.audio?.parts?(()=>{
  const audioFiles={};
  for(const p of version.audio.parts)audioFiles[p.language+'-'+p.page+'-'+p.beat]='/api/audio/'+p.hash+'.mp3';
  const scenePath=version.story.renderer==='little-red'?'/stories/little-red/scene.js':'/paper-layers.js';
  const pkg={...version.story,id:version.draft_id,version:version.id,versionNumber:version.number,scene:scenePath,audio:'/',audioFiles};
  return import(scenePath).then(sceneMod=>({story:pkg,createScene:(canvas,options={})=>sceneMod.createScene(canvas,{...options,story:pkg})}));
 })():loadPreview(versionId);
 load.then(loaded=>{
  if(disposed)return;story=loaded.story;page=Math.min(startPage,story.pages.length-1);scene=loaded.createScene($('canvas'));
  for(let i=startPage;i<Math.min(startPage+count,story.pages.length);i++){
   const button=document.createElement('button');button.textContent='Page '+(i+1);button.dataset.pageChoice=String(i);button.onclick=()=>go(i);$('pages').append(button);
  }
  go(page);frame=requestAnimationFrame(draw);
 }).catch(err=>{if(!disposed){if(err?.status===401){onUnauthorized();return;}$('status').textContent='The preview could not load. Refresh saved work to try again.';$('canvas').hidden=true;}});
 return ()=>{disposed=true;cancelAnimationFrame(frame);clock.dispose();audio?.pause();};
}
