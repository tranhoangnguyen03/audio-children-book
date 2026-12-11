import {setTimeout as pause} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

// Run under a service manager. Queue state and outputs remain in the Site database.
export async function runWorker({origin,siteToken,workerKey,signal,fetchImpl=fetch,renderFrames,onEvent=console.log}){
 const base=new URL(origin);if(!['https:','http:'].includes(base.protocol))throw Error('Invalid Site URL');
 if(base.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(base.hostname))throw Error('Use HTTPS for hosted workers');
 async function post(action,body){
  const response=await fetchImpl(new URL('/api/worker/'+action,base),{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+workerKey,...(siteToken?{'OAI-Sites-Authorization':'Bearer '+siteToken}:{})},body:JSON.stringify(body),signal});
  if(response.ok&&response.headers.get('Content-Type')?.includes('application/x-ndjson')){
   let buffer='',result;const reader=response.body.getReader(),decoder=new TextDecoder();
   const consume=line=>{if(!line.trim())return;const event=JSON.parse(line);if(event.type==='done')result=event.result;if(event.type==='error')throw Error(event.message);};
   while(true){const chunk=await reader.read();if(chunk.done)break;buffer+=decoder.decode(chunk.value,{stream:true});let end;while((end=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,end));buffer=buffer.slice(end+1);}}if(buffer.trim())consume(buffer);
   if(result===undefined)throw Error('Worker connection ended before a result. Saved work will be recovered.');return result;
  }
  const value=await response.json();if(!response.ok)throw Error(value.error||'Worker HTTP '+response.status);return value;
 }
 while(!signal?.aborted){
  let lease,timer;
  try{
   lease=await post('claim',{});if(!lease){await pause(2500,undefined,{signal});continue;}
   onEvent(JSON.stringify({event:'claimed',jobId:lease.id}));
   let heartbeat=Promise.resolve(),leaseError;
   timer=setInterval(()=>{heartbeat=heartbeat.then(()=>post('heartbeat',lease)).catch(error=>{leaseError=error;});},15000);
   let frames;
   while(!signal?.aborted){
    if(leaseError)throw leaseError;
    const result=await post('advance',{...lease,...(frames?{frames}:{})});frames=undefined;
    if(result.needsFrames){frames=await renderFrames(result.story);continue;}
    if(result.waiting){await pause(10000,undefined,{signal});continue;}
    onEvent(JSON.stringify({event:result.status,jobId:lease.id,phase:result.state?.phase,...(result.error?{error:result.error}:{})}));
    if(['complete','failed'].includes(result.status))break;
   }
  }catch(error){if(!signal?.aborted){onEvent(JSON.stringify({event:'worker_error',jobId:lease?.id,message:error.message}));await pause(5000,undefined,{signal}).catch(()=>{});}}
  finally{clearInterval(timer);}
 }
}

export async function renderPrototypeFrames(story){
 const {createCanvas,Path2D}=await import('@napi-rs/canvas');
 globalThis.Path2D=Path2D;
 globalThis.document={createElement(tag){if(tag!=='canvas')throw Error('Unsupported render element');const canvas=createCanvas(1000,850);return canvas;}};
 const {captureFrames}=await import('../public/inspection.js');
 return captureFrames(story,story.pages.map((_,i)=>i));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {STUDIO_SITE_URL,STUDIO_SITE_TOKEN,STUDIO_WORKER_KEY}=process.env;
 if(!STUDIO_SITE_URL||!STUDIO_WORKER_KEY)throw Error('Set STUDIO_SITE_URL and STUDIO_WORKER_KEY; Sites hosting also requires STUDIO_SITE_TOKEN.');
 const controller=new AbortController();for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>controller.abort());
 await runWorker({origin:STUDIO_SITE_URL,siteToken:STUDIO_SITE_TOKEN,workerKey:STUDIO_WORKER_KEY,signal:controller.signal,renderFrames:renderPrototypeFrames});
}
