import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {timingSafeEqual,createHmac} from 'node:crypto';
import {openStore,root} from './storage.mjs';
import {handleAPI} from '../dist/selfhost/api.mjs';
import {handleMCP} from '../dist/selfhost/mcp.mjs';
const password=process.env.STUDIO_PASSWORD,workerKey=process.env.STUDIO_WORKER_KEY;
if(!password||!workerKey||workerKey.length<24)throw Error('Set STUDIO_PASSWORD and STUDIO_WORKER_KEY (24+ characters).');
const sessionToken=createHmac('sha256',workerKey).update('papercraft-session:'+password).digest('base64url');
const origins=(process.env.STUDIO_ORIGIN||'http://127.0.0.1:3000').split(',').map(s=>s.trim()).filter(Boolean).map(s=>new URL(s));
if(!origins.length)throw Error('STUDIO_ORIGIN must be a plain HTTP(S) origin.');
for(const o of origins){
 if(!['http:','https:'].includes(o.protocol)||o.pathname!=='/'||o.username||o.password)throw Error('STUDIO_ORIGIN must be a plain HTTP(S) origin.');
 if(o.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(o.hostname))throw Error('Non-local hosting requires an HTTPS origin and a TLS reverse proxy.');
}
const store=openStore(process.env.STUDIO_DATA_DIR||resolve(root,'data'));
const env={...process.env,...store,STUDIO_BACKGROUND_JOBS:'true'};
const equal=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeNext=v=>typeof v==='string'&&v.startsWith('/')&&!v.startsWith('//')?v:'/studio.html';
const cookieValue=(header,name)=>{for(const part of (header||'').split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}return '';};
const favicon='<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'8\' fill=\'%23385d50\'/%3E%3Cpath d=\'M9 9h14v14H9z\' fill=\'%23f2e4c7\'/%3E%3C/svg%3E">';
const loginPage=(next,error='')=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${favicon}<title>Sign in · Papercraft Studio</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#ece0c7;color:#2c2a29;font-family:system-ui,-apple-system,sans-serif;padding:24px}main{width:100%;max-width:360px;background:#faf5ea;border:1px solid #d5c7ab;border-radius:14px;padding:24px;box-sizing:border-box}h1{margin:0 0 8px;font-size:1.35rem}p{margin:0 0 16px;font-size:.95rem;color:#575148}label{display:block;font-size:.9rem;font-weight:600;margin-bottom:6px}input[type=password]{width:100%;box-sizing:border-box;padding:10px 12px;font-size:1rem;border:1px solid #b9ab90;border-radius:8px;background:#fff;color:#2c2a29;margin-bottom:14px}button{width:100%;padding:10px 14px;font-size:1rem;font-weight:600;border:0;border-radius:8px;background:#385d50;color:#fff;cursor:pointer}.err{color:#8c2f2b;font-weight:600;margin-bottom:12px}</style></head><body><main><h1>Papercraft Studio</h1><p>Enter the family password to continue.</p>${error?`<p class="err" role="alert">${esc(error)}</p>`:''}<form method="post" action="/login"><input type="hidden" name="next" value="${esc(safeNext(next))}"><label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="current-password" autofocus required><button type="submit">Sign in</button></form></main></body></html>`;
const publicRoot=resolve(root,'public');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.mp3':'audio/mpeg','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const host=(req.headers.host||'').toLowerCase();
  const rawPath=typeof req.url==='string'?req.url.split('?')[0]:'';
  const isWorkerReq=rawPath.startsWith('/api/worker/');
  const reqOrigin=origins.find(o=>o.host.toLowerCase()===host)||(origins.length===1||isWorkerReq?origins[0]:null);
  if(!reqOrigin){res.writeHead(400).end();return;}
  const url=new URL(req.url,reqOrigin);if(url.origin!==reqOrigin.origin){res.writeHead(400).end();return;}
  const session=cookieValue(req.headers.cookie,'papercraft_session');
  if(url.pathname==='/login'){
   const next=safeNext(url.searchParams.get('next'));
   if(req.method==='GET'){
    if(equal(session,sessionToken)){res.writeHead(303,{Location:next,'Cache-Control':'no-store'}).end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(loginPage(next));return;
   }
   if(req.method==='POST'){
    if(req.headers.origin&&req.headers.origin!==reqOrigin.origin){res.writeHead(403).end();return;}
    const form=new URLSearchParams(await new Response(Readable.toWeb(req)).text());
    const target=safeNext(form.get('next'));
    if(!equal(form.get('password')||'',password)){res.writeHead(401,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(loginPage(target,'Incorrect password.'));return;}
    const secure=reqOrigin.protocol==='https:'?'; Secure':'';
    res.writeHead(303,{Location:target,'Set-Cookie':`papercraft_session=${sessionToken}; HttpOnly; SameSite=Lax; Path=/${secure}`,'Cache-Control':'no-store'}).end();return;
   }
  }
  const worker=url.pathname.startsWith('/api/worker/');
  const auth=req.headers.authorization||'';
  const allowed=worker?equal(auth,'Bearer '+workerKey):(equal(session,sessionToken)||equal(auth,'Bearer '+password));
  if(!allowed){
   if(!worker&&req.method==='GET'&&!url.pathname.startsWith('/api/')&&url.pathname!=='/mcp'&&(req.headers.accept||'').includes('text/html')){
    res.writeHead(401,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(loginPage(url.pathname+url.search));return;
   }
   res.writeHead(401,{'Cache-Control':'no-store'}).end('Authentication required');return;
  }
  let response;
  if(url.pathname.startsWith('/api/')||url.pathname==='/mcp'){
   const init={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
   const request=new Request(url,init);
   if(url.pathname==='/mcp'||url.pathname==='/api/studio'){
    if(req.method!=='POST'||!request.headers.get('Content-Type')?.includes('application/json')||(request.headers.has('Origin')&&request.headers.get('Origin')!==reqOrigin.origin))response=new Response('JSON POST required',{status:403});
    else response=await handleMCP(request,env);
   }else response=await handleAPI(request,env);
  }else{
   const path=resolve(publicRoot,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
   if(!path.startsWith(publicRoot+sep)||!['GET','HEAD'].includes(req.method))response=new Response('Not found',{status:404});
   else {try{const info=await stat(path);if(!info.isFile())throw Error();const etag=`W/"${info.size}-${Math.trunc(info.mtimeMs)}"`;if(req.headers['if-none-match']===etag)response=new Response(null,{status:304,headers:{'Cache-Control':'no-cache',ETag:etag}});else response=new Response(req.method==='HEAD'?null:await readFile(path),{headers:{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-cache',ETag:etag}});}catch{response=new Response('Not found',{status:404});}}
  }
  res.writeHead(response.status,Object.fromEntries(response.headers));
  if(response.body&&req.method!=='HEAD')await pipeline(Readable.fromWeb(response.body),res);else res.end();
 }catch(error){console.error('selfhost.request',error.message);if(!res.headersSent)res.writeHead(500);res.end();}
});
server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('Papercraft Studio listening for '+origins.map(o=>o.origin).join(', ')));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.close(()=>{store.close();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();});
