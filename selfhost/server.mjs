import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {openStore,root} from './storage.mjs';
import {handleAPI} from '../dist/selfhost/api.mjs';
import {handleMCP} from '../dist/selfhost/mcp.mjs';
const password=process.env.STUDIO_PASSWORD,workerKey=process.env.STUDIO_WORKER_KEY;
if(!password||password.length<16||!workerKey||workerKey.length<24)throw Error('Set STUDIO_PASSWORD (16+ characters) and STUDIO_WORKER_KEY (24+ characters).');
const origin=new URL(process.env.STUDIO_ORIGIN||'http://127.0.0.1:3000');
if(!['http:','https:'].includes(origin.protocol)||origin.pathname!=='/'||origin.username||origin.password)throw Error('STUDIO_ORIGIN must be a plain HTTP(S) origin.');
if(origin.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(origin.hostname))throw Error('Non-local hosting requires an HTTPS origin and a TLS reverse proxy.');
const store=openStore(process.env.STUDIO_DATA_DIR||resolve(root,'data'));
const env={...process.env,...store,STUDIO_BACKGROUND_JOBS:'true'};
const equal=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const publicRoot=resolve(root,'public');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.mp3':'audio/mpeg','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin);if(url.origin!==origin.origin){res.writeHead(400).end();return;}
  const worker=url.pathname.startsWith('/api/worker/');
  const auth=req.headers.authorization||'';
  const allowed=worker?equal(auth,'Bearer '+workerKey):equal(auth,'Basic '+Buffer.from('studio:'+password).toString('base64'));
  if(!allowed){res.writeHead(401,{'WWW-Authenticate':'Basic realm="Papercraft Studio", charset="UTF-8"','Cache-Control':'no-store'}).end('Authentication required');return;}
  let response;
  if(url.pathname.startsWith('/api/')||url.pathname==='/mcp'){
   const init={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
   const request=new Request(url,init);
   if(url.pathname==='/mcp'||url.pathname==='/api/studio'){
    if(req.method!=='POST'||!request.headers.get('Content-Type')?.includes('application/json')||(request.headers.has('Origin')&&request.headers.get('Origin')!==origin.origin))response=new Response('JSON POST required',{status:403});
    else response=await handleMCP(request,env);
   }else response=await handleAPI(request,env);
  }else{
   const path=resolve(publicRoot,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
   if(!path.startsWith(publicRoot+sep)||!['GET','HEAD'].includes(req.method))response=new Response('Not found',{status:404});
   else {try{if(!(await stat(path)).isFile())throw Error();response=new Response(req.method==='HEAD'?null:await readFile(path),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache'}});}catch{response=new Response('Not found',{status:404});}}
  }
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(response.body&&req.method!=='HEAD')await pipeline(Readable.fromWeb(response.body),res);else res.end();
 }catch(error){console.error('selfhost.request',error.message);if(!res.headersSent)res.writeHead(500);res.end();}
});
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('Papercraft Studio listening at '+origin.origin));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.close(()=>{store.close();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();});
