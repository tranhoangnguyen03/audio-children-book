import {insist,Problem} from './story';
import {recordUsage} from './auth';
export function modelReady(env:any){return !!(env.STUDIO_API_BASE&&env.STUDIO_MODEL&&env.STUDIO_API_KEY);}
export class ModelError extends Problem {
 constructor(public code:string,message:string,public receivedChars=0,public elapsedMs=0,public providerStatus?:number){super(502,message);this.name='ModelError';}
}
export async function modelJSON(env:any,messages:any[],onProgress:(n:number)=>void=()=>{}){
 insist(modelReady(env),'The story model connection is not configured yet.',503);
 const base=new URL(env.STUDIO_API_BASE);insist(base.protocol==='https:','The model connection requires HTTPS.',503);
 const started=Date.now();let output='',finish='';
 const inChars=JSON.stringify(messages).length;
 let responded=false,logged=false;
 const logAttempt=async()=>{
  if(logged||(!responded&&!output.length))return;
  logged=true;
  try{
   await recordUsage(env,{userId:env.usageUserId||env.user?.id||'admin',draftId:env.usageDraftId||null,jobId:env.usageJobId||null,kind:'llm',model:env.STUDIO_MODEL||null,inputChars:inChars,outputChars:output.length,units:1});
  }catch{}
 };
 try{
  const response=await fetch(base.href.replace(/\/$/,'')+'/chat/completions',{method:'POST',headers:{'Authorization':'Bearer '+env.STUDIO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:env.STUDIO_MODEL,messages,stream:true}),signal:AbortSignal.timeout(300000)});
  if(!response.ok)throw new ModelError('provider_http',`The story service returned HTTP ${response.status}. Saved work is kept. Retry when the service is available.`,0,Date.now()-started,response.status);
  responded=true;
  if(response.headers.get('Content-Type')?.includes('text/event-stream')){
   const reader=response.body!.getReader(),decoder=new TextDecoder();let buffer='';
   const consume=(line:string)=>{if(!line.startsWith('data:'))return;const raw=line.slice(5).trim();if(!raw||raw==='[DONE]')return;let part;try{part=JSON.parse(raw);}catch{return;}if(part.error)throw new ModelError('provider_stream','The story service stopped its response before finishing. Saved work is kept.');const choice=part.choices?.[0];output+=choice?.delta?.content||'';finish=choice?.finish_reason||finish;insist(output.length<700000,'The model response is too large.',502);onProgress(output.length);};
   while(true){const r=await reader.read();if(r.done)break;buffer+=decoder.decode(r.value,{stream:true});let i;while((i=buffer.indexOf('\n'))!==-1){consume(buffer.slice(0,i));buffer=buffer.slice(i+1);}}if(buffer)consume(buffer);
  }else{const data:any=await response.json();output=data.choices?.[0]?.message?.content||'';finish=data.choices?.[0]?.finish_reason||'';onProgress(output.length);}
  await logAttempt();
  if(finish==='length')throw new ModelError('output_limit','The story service reached its response-size limit. Completed pages are saved. Retry the unfinished page; if this repeats, reduce its scene complexity.');
  const plain=output.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  try{return JSON.parse(plain);}catch{throw new ModelError('incomplete_response','The story service returned an incomplete proposal. Completed work is saved; retry the unfinished part.');}
 }catch(e){
  await logAttempt();
  if(e instanceof ModelError){e.receivedChars=output.length;e.elapsedMs=Date.now()-started;throw e;}
  if(e instanceof Error&&['TimeoutError','AbortError'].includes(e.name))throw new ModelError('model_timeout','The story service did not finish this part within 5 minutes. Completed pages are saved. Continue preparation to retry only the unfinished work.',output.length,Date.now()-started);
  if(e instanceof Problem)throw e;
  throw new ModelError('connection_lost','The connection to the story service ended before this part finished. Completed work is saved. Continue preparation to retry the unfinished work.',output.length,Date.now()-started);
 }
}
