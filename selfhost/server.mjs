import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {timingSafeEqual} from 'node:crypto';
import {openStore,root} from './storage.mjs';
import {ensureFounderAdmin,authenticateUser,verifyAdminBearer,createSession,getSessionUser,deleteSession,signupWithInvite,completePasswordReset} from '../dist/selfhost/auth.mjs';
import {handleAPI} from '../dist/selfhost/api.mjs';
import {handleMCP} from '../dist/selfhost/mcp.mjs';

const password=process.env.STUDIO_PASSWORD,workerKey=process.env.STUDIO_WORKER_KEY;
if(!password||!workerKey||workerKey.length<24)throw Error('Set STUDIO_PASSWORD and STUDIO_WORKER_KEY (24+ characters).');
const origins=(process.env.STUDIO_ORIGIN||'http://127.0.0.1:3000').split(',').map(s=>s.trim()).filter(Boolean).map(s=>new URL(s));
if(!origins.length)throw Error('STUDIO_ORIGIN must be a plain HTTP(S) origin.');
for(const o of origins){
 if(!['http:','https:'].includes(o.protocol)||o.pathname!=='/'||o.username||o.password)throw Error('STUDIO_ORIGIN must be a plain HTTP(S) origin.');
 if(o.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(o.hostname))throw Error('Non-local hosting requires an HTTPS origin and a TLS reverse proxy.');
}

const store=openStore(process.env.STUDIO_DATA_DIR||resolve(root,'data'));
const env={...process.env,...store,STUDIO_BACKGROUND_JOBS:'true'};
await ensureFounderAdmin(env,password);

const equal=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
function readForm(req,limit=16384){
 const cl=Number(req.headers['content-length']);
 if(Number.isFinite(cl)&&cl>limit){req.pause();return Promise.resolve(null);}
 return new Promise((resolve,reject)=>{
  const chunks=[];let total=0,done=false;
  const cleanup=()=>{req.off('data',onData);req.off('end',onEnd);req.off('error',onError);req.off('close',onClose);};
  const onData=chunk=>{
   if(done)return;
   total+=chunk.length;
   if(total>limit){done=true;cleanup();req.pause();resolve(null);return;}
   chunks.push(chunk);
  };
  const onEnd=()=>{if(done)return;done=true;cleanup();resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));};
  const onError=err=>{if(done)return;done=true;cleanup();reject(err);};
  const onClose=()=>{if(done)return;done=true;cleanup();reject(new Error('Request aborted'));};
  req.on('data',onData);req.on('end',onEnd);req.on('error',onError);req.on('close',onClose);
 });
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeNext=v=>{
 if(typeof v!=='string'||!v.startsWith('/')||v.startsWith('//')||v.includes('\\'))return '/';
 try{
  const u=new URL(v,'http://127.0.0.1');
  const out=u.pathname+u.search+u.hash;
  return u.origin==='http://127.0.0.1'&&out.startsWith('/')&&!out.startsWith('//')?out:'/';
 }catch{return '/';}
};
const cookieValue=(header,name)=>{for(const part of (header||'').split(';')){const i=part.indexOf('=');if(i>0&&part.slice(0,i).trim()===name)return part.slice(i+1).trim();}return '';};
const cookieFlags=reqOrigin=>`HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${reqOrigin.protocol==='https:'?'; Secure':''}`;
const clearCookieFlags=reqOrigin=>`HttpOnly; SameSite=Lax; Path=/; Max-Age=0${reqOrigin.protocol==='https:'?'; Secure':''}`;

const loginFailures=new Map();
const isLoopback=addr=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(addr||'');
const clientIp=req=>{
 const remote=req.socket.remoteAddress||'local';
 if(!isLoopback(remote))return remote;
 const xff=String(req.headers['x-forwarded-for']||'').split(',').map(s=>s.trim()).filter(Boolean);
 return xff.length?xff[xff.length-1]:remote;
};
function isRateLimited(ip){
 const rec=loginFailures.get(ip);if(!rec)return false;
 if(Date.now()-rec.start>900000){loginFailures.delete(ip);return false;}
 return rec.count>=10;
}
function recordLoginFailure(ip){
 const now=Date.now(),rec=loginFailures.get(ip);
 if(!rec||now-rec.start>900000)loginFailures.set(ip,{count:1,start:now});
 else rec.count++;
}

const favicon='<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 32 32\'%3E%3Crect width=\'32\' height=\'32\' rx=\'8\' fill=\'%23385d50\'/%3E%3Cpath d=\'M9 9h14v14H9z\' fill=\'%23f2e4c7\'/%3E%3C/svg%3E">';
const authShell=(title,body)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${favicon}<title>${esc(title)} · Papercraft Studio</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#ece0c7;color:#2c2a29;font-family:system-ui,-apple-system,sans-serif;padding:24px}main{width:100%;max-width:380px;background:#faf5ea;border:1px solid #d5c7ab;border-radius:14px;padding:24px;box-sizing:border-box}h1{margin:0 0 8px;font-size:1.35rem}p{margin:0 0 16px;font-size:.95rem;color:#575148}label{display:block;font-size:.9rem;font-weight:600;margin-bottom:6px}input{width:100%;box-sizing:border-box;padding:10px 12px;font-size:1rem;border:1px solid #b9ab90;border-radius:8px;background:#fff;color:#2c2a29;margin-bottom:14px}button{width:100%;padding:10px 14px;font-size:1rem;font-weight:600;border:0;border-radius:8px;background:#385d50;color:#fff;cursor:pointer}.err{color:#8c2f2b;font-weight:600;margin-bottom:12px}.alt{margin:16px 0 0;font-size:.9rem;text-align:center}.alt a{color:#385d50;font-weight:600}</style></head><body><main>${body}</main></body></html>`;
const wipeScript='<script>(function(){try{const stale=__STALE__,inflight=Number(localStorage.getItem("paperbooks:loggingOut")||0),explicit=(inflight>0&&Date.now()-inflight<15000)||(!stale&&localStorage.getItem("paperbooks:signedOutClean")==="true"),wipePrefs=!explicit;for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(!k)continue;if(k.startsWith("paperbooks:offline:")||k.startsWith("studio-edit-pending:")||(wipePrefs&&(k.startsWith("paperbooks:favorite:")||k.startsWith("paperbooks:progress:")||k==="paperbooks:owner"||k==="paperbooks:signedOutClean"||k==="paperbooks:loggingOut")))localStorage.removeItem(k);}}catch{}if("caches"in window){caches.keys().then(ks=>Promise.all(ks.filter(k=>k==="papercraft-catalog-v1"||k.startsWith("papercraft-story-")||k.startsWith("papercraft-tmp-")).map(k=>caches.delete(k)))).catch(()=>{});}})();</script>';
const loginPage=(next,error='',identifier='',{wipe=false,staleSession=false}={})=>authShell('Sign in',`<h1>Papercraft Studio</h1><p>Sign in with your username or email.</p>${error?`<p class="err" role="alert">${esc(error)}</p>`:''}<form method="post" action="/login"><input type="hidden" name="next" value="${esc(safeNext(next))}"><label for="id">Username or email</label><input id="id" type="text" name="identifier" value="${esc(identifier)}" autocomplete="username" autofocus required><label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="current-password" required><button type="submit">Sign in</button></form><p class="alt"><a href="/signup">Have an invite code? Create account</a></p>${wipe?wipeScript.replace('__STALE__',staleSession?'true':'false'):''}`);
const signupPage=({invite='',username='',email='',error='',wipe=false,staleSession=false}={})=>authShell('Create account',`<h1>Join Papercraft Studio</h1><p>Enter your invite code to create your family bookshelf.</p>${error?`<p class="err" role="alert">${esc(error)}</p>`:''}<form method="post" action="/signup"><label for="inv">Invite code</label><input id="inv" type="text" name="invite" value="${esc(invite)}" autofocus required><label for="user">Username</label><input id="user" type="text" name="username" value="${esc(username)}" autocomplete="username" required pattern="[a-zA-Z0-9_.\\-]{3,32}"><label for="mail">Email (optional)</label><input id="mail" type="email" name="email" value="${esc(email)}" autocomplete="email"><label for="pw">Password (8+ characters)</label><input id="pw" type="password" name="password" autocomplete="new-password" minlength="8" required><button type="submit">Create account</button></form><p class="alt"><a href="/login">Already have an account? Sign in</a></p>${wipe?wipeScript.replace('__STALE__',staleSession?'true':'false'):''}`);
const resetPage=(token='',error='',{wipe=false,staleSession=false}={})=>authShell('Reset password',`<h1>Reset password</h1><p>Choose a new password for your account.</p>${error?`<p class="err" role="alert">${esc(error)}</p>`:''}<form method="post" action="/reset"><input type="hidden" name="token" value="${esc(token)}"><label for="pw">New password (8+ characters)</label><input id="pw" type="password" name="password" autocomplete="new-password" minlength="8" autofocus required><button type="submit">Save new password</button></form><p class="alt"><a href="/login">Back to sign in</a></p>${wipe?wipeScript.replace('__STALE__',staleSession?'true':'false'):''}`);

const publicRoot=resolve(root,'public');
const shareStaticPaths=new Set(['/styles.css','/studio.css','/reader.js','/scene-clock.js','/preferences.js','/ui.js','/paper-layers.js','/offline.js','/stories/little-red/scene.js']);
const publicPwaPaths=new Set(['/manifest.webmanifest','/sw.js','/icons/icon-192.png','/icons/icon-512.png','/icons/apple-touch-icon.png']);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json; charset=utf-8','.mp3':'audio/mpeg','.png':'image/png','.svg':'image/svg+xml'};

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
     if(await getSessionUser(env,session)){res.writeHead(303,{Location:next,'Cache-Control':'no-store'}).end();return;}
     const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'};
     if(session)headers['Set-Cookie']=`papercraft_session=; ${clearCookieFlags(reqOrigin)}`;
     res.writeHead(200,headers).end(loginPage(next,'','',{wipe:true,staleSession:Boolean(session)}));return;
    }
   if(req.method==='POST'){
    if(req.headers.origin&&req.headers.origin!==reqOrigin.origin){res.writeHead(403).end();return;}
    const ip=clientIp(req);
    const form=await readForm(req);
    if(!form){res.writeHead(413,{'Cache-Control':'no-store',Connection:'close'}).end('Request body too large.');res.once('finish',()=>req.destroy());return;}
    const target=safeNext(form.get('next')),identifier=form.get('identifier')||'';
    if(isRateLimited(ip)){res.writeHead(429,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(loginPage(target,'Too many sign-in attempts. Wait a few minutes and try again.',identifier));return;}
    const user=await authenticateUser(env,identifier,form.get('password')||'');
    if(!user){recordLoginFailure(ip);res.writeHead(401,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(loginPage(target,'Incorrect username/email or password.',identifier));return;}
    loginFailures.delete(ip);
    const created=await createSession(env,user.id);
    res.writeHead(303,{Location:target,'Set-Cookie':`papercraft_session=${created.id}; ${cookieFlags(reqOrigin)}`,'Cache-Control':'no-store'}).end();return;
   }
  }

  if(url.pathname==='/signup'){
   if(req.method==='GET'){
    if(await getSessionUser(env,session)){res.writeHead(303,{Location:'/','Cache-Control':'no-store'}).end();return;}
    const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'};
    if(session)headers['Set-Cookie']=`papercraft_session=; ${clearCookieFlags(reqOrigin)}`;
    res.writeHead(200,headers).end(signupPage({invite:url.searchParams.get('invite')||'',wipe:true,staleSession:true}));return;
   }
   if(req.method==='POST'){
    if(req.headers.origin&&req.headers.origin!==reqOrigin.origin){res.writeHead(403).end();return;}
    const form=await readForm(req);
    if(!form){res.writeHead(413,{'Cache-Control':'no-store',Connection:'close'}).end('Request body too large.');res.once('finish',()=>req.destroy());return;}
    const invite=form.get('invite')||'',username=form.get('username')||'',email=form.get('email')||'',pw=form.get('password')||'';
    try{
     const user=await signupWithInvite(env,{invite,username,email,password:pw});
     const created=await createSession(env,user.id);
     res.writeHead(303,{Location:'/','Set-Cookie':`papercraft_session=${created.id}; ${cookieFlags(reqOrigin)}`,'Cache-Control':'no-store'}).end();return;
    }catch(err){
     const status=err?.status||400;
     res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(signupPage({invite,username,email,error:err.message||'Could not create account.'}));return;
    }
   }
  }

  if(url.pathname==='/reset'){
   if(req.method==='GET'){
    const active=session?await getSessionUser(env,session):null;
    const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'};
    if(session&&!active)headers['Set-Cookie']=`papercraft_session=; ${clearCookieFlags(reqOrigin)}`;
    res.writeHead(200,headers).end(resetPage(url.searchParams.get('token')||'','',{wipe:true,staleSession:true}));return;
   }
   if(req.method==='POST'){
    if(req.headers.origin&&req.headers.origin!==reqOrigin.origin){res.writeHead(403).end();return;}
    const form=await readForm(req);
    if(!form){res.writeHead(413,{'Cache-Control':'no-store',Connection:'close'}).end('Request body too large.');res.once('finish',()=>req.destroy());return;}
    const token=form.get('token')||'',pw=form.get('password')||'';
    try{
     const user=await completePasswordReset(env,token,pw);
     const created=await createSession(env,user.id);
     res.writeHead(303,{Location:'/','Set-Cookie':`papercraft_session=${created.id}; ${cookieFlags(reqOrigin)}`,'Cache-Control':'no-store'}).end();return;
    }catch(err){
     res.writeHead(err?.status||400,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(resetPage(token,err.message||'Could not reset password.'));return;
    }
   }
  }

  if(url.pathname==='/logout'&&req.method==='POST'){
   if(req.headers.origin&&req.headers.origin!==reqOrigin.origin){res.writeHead(403).end();return;}
   await deleteSession(env,session);
   const headers={'Set-Cookie':`papercraft_session=; ${clearCookieFlags(reqOrigin)}`,'Cache-Control':'no-store'};
   if((req.headers.accept||'').includes('application/json')){
    res.writeHead(200,{...headers,'Content-Type':'application/json'}).end(JSON.stringify({ok:true}));return;
   }
   res.writeHead(303,{...headers,Location:'/login'}).end();return;
  }

  const worker=url.pathname.startsWith('/api/worker/');
  const hasAuth=Object.prototype.hasOwnProperty.call(req.headers,'authorization');
  const auth=typeof req.headers.authorization==='string'?req.headers.authorization:'';
  const publicShare=(['GET','HEAD'].includes(req.method))&&(url.pathname.startsWith('/api/shared/')||(url.pathname==='/reader.html'&&!!url.searchParams.get('share'))||shareStaticPaths.has(url.pathname));
  const publicPwa=(['GET','HEAD'].includes(req.method))&&publicPwaPaths.has(url.pathname);
  const ip=clientIp(req);
  let user=null;
  let allowed=false;
  if(worker){
   allowed=equal(auth,'Bearer '+workerKey);
  }else if(hasAuth){
   const match=/^Bearer\s+(.+)$/i.exec(auth);
   if(isRateLimited(ip)){res.writeHead(429,{'Cache-Control':'no-store'}).end('Too many authentication attempts.');return;}
   user=match?await verifyAdminBearer(env,match[1].trim()):null;
   if(user){loginFailures.delete(ip);allowed=true;}
   else recordLoginFailure(ip);
  }else if(session){
   user=await getSessionUser(env,session);
   allowed=!!user;
  }
  if(!allowed&&(publicShare||publicPwa))allowed=true;

  if(!allowed){
   if(!worker&&req.method==='GET'&&!url.pathname.startsWith('/api/')&&url.pathname!=='/mcp'&&(req.headers.accept||'').includes('text/html')){
    const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'};
    if(session)headers['Set-Cookie']=`papercraft_session=; ${clearCookieFlags(reqOrigin)}`;
    res.writeHead(401,headers).end(loginPage(url.pathname+url.search,'','',{wipe:true,staleSession:Boolean(session)}));return;
   }
   res.writeHead(401,{'Cache-Control':'no-store'}).end('Authentication required');return;
  }

  const reqEnv=worker?{...env,isWorker:true}:{...env,user};
  let response;
  if(url.pathname.startsWith('/api/')||url.pathname==='/mcp'){
   const init={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
   const request=new Request(url,init);
   if(url.pathname==='/mcp'||url.pathname==='/api/studio'){
    if(req.method!=='POST'||!request.headers.get('Content-Type')?.includes('application/json')||(request.headers.has('Origin')&&request.headers.get('Origin')!==reqOrigin.origin))response=new Response('JSON POST required',{status:403});
    else response=await handleMCP(request,reqEnv);
   }else response=await handleAPI(request,reqEnv);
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
