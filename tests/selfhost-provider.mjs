// Explicit test-only preload. No production code loads this file.
import {appendFileSync} from 'node:fs';
const original=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 if(String(url)==='https://fixture.invalid/v1/chat/completions'){
  const body=JSON.parse(options.body),planning=body.messages[0].content.includes('parent’s story edit planner');
  appendFileSync(process.env.FIXTURE_CALLS,planning?'plan\n':'patch\n');
  const output=planning?{summary:'Change only page 1 background.',tasks:[{page:1,facets:['visuals'],instruction:'Set background to #dce4ed.',dependsOn:[]}]}:{summary:'Changed only background.',background:'#dce4ed'};
  return new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(output)},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 }
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('External network forbidden in self-host tests');
 return original(url,options);
};
