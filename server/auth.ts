import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {Problem,insist} from './story';

const now=()=>new Date().toISOString();
const qOne=async(env:any,sql:string,...args:any[])=>env.DB.prepare(sql).bind(...args).first();
const qAll=async(env:any,sql:string,...args:any[])=>(await env.DB.prepare(sql).bind(...args).all()).results;

export function hashPassword(password:string){
 const salt=randomBytes(16).toString('hex');
 return 'scrypt$'+salt+'$'+scryptSync(password,salt,64).toString('hex');
}
export function verifyPassword(password:string,stored:string){
 const parts=String(stored||'').split('$');
 if(parts.length!==3||parts[0]!=='scrypt')return false;
 const expected=Buffer.from(parts[2],'hex'),actual=scryptSync(password,parts[1],64);
 return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
export async function ensureFounderAdmin(env:any,initialPassword:string){
 const existing=await qOne(env,"SELECT id FROM users WHERE id='admin'");
 if(!existing){
  const date=now();
  await env.DB.prepare("INSERT INTO users (id,username,email,password_hash,role,disabled,created_at,updated_at) VALUES ('admin','bamemeo',NULL,?,'admin',0,?,?)").bind(hashPassword(initialPassword),date,date).run();
 }
 for(const alias of ['nguyen','giang','bamemeo']){
  await env.DB.prepare("INSERT OR IGNORE INTO user_aliases (alias,user_id) VALUES (?,'admin')").bind(alias).run();
 }
}
export async function findUserByIdentifier(env:any,identifier:string){
 const key=String(identifier||'').trim().toLowerCase();
 if(!key)return null;
 return (await qOne(env,'SELECT * FROM users WHERE lower(username)=? OR lower(email)=? LIMIT 1',key,key))
  ||(await qOne(env,'SELECT u.* FROM user_aliases a JOIN users u ON u.id=a.user_id WHERE lower(a.alias)=? LIMIT 1',key));
}
export async function authenticateUser(env:any,identifier:string,password:string){
 const user=await findUserByIdentifier(env,identifier);
 if(!user||user.disabled||!verifyPassword(String(password||''),user.password_hash))return null;
 return {id:user.id,username:user.username,email:user.email,role:user.role};
}
export async function verifyAdminBearer(env:any,password:string){
 const row=await qOne(env,"SELECT id,username,email,role,disabled,password_hash FROM users WHERE id='admin'");
 if(!row||row.disabled||!verifyPassword(String(password||''),row.password_hash))return null;
 return {id:row.id,username:row.username,email:row.email,role:row.role};
}
export async function createSession(env:any,userId:string){
 const id=randomBytes(32).toString('base64url'),created=now(),expiresAt=new Date(Date.now()+30*86400*1000).toISOString();
 await env.DB.prepare('INSERT INTO sessions (id,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(id,userId,expiresAt,created).run();
 return {id,expiresAt};
}
export async function getSessionUser(env:any,sessionId:string){
 if(!sessionId)return null;
 const row=await qOne(env,'SELECT u.id,u.username,u.email,u.role,u.disabled,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?',sessionId);
 if(!row)return null;
 if(row.disabled||Date.parse(row.expires_at)<=Date.now()){
  await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(sessionId).run();
  return null;
 }
 return {id:row.id,username:row.username,email:row.email,role:row.role};
}
export async function deleteSession(env:any,sessionId:string){
 if(sessionId)await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(sessionId).run();
}
export async function deleteUserSessions(env:any,userId:string){
 await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(userId).run();
}
export async function signupWithInvite(env:any,input:any){
 const code=String(input.invite||'').trim();
 insist(code,'Enter an invite code.');
 const invite=await qOne(env,'SELECT * FROM invites WHERE code=? AND revoked=0 AND uses<max_uses',code);
 insist(invite,'Invalid or already used invite code.',400);
 const username=String(input.username||'').trim().toLowerCase();
 insist(/^[a-z0-9._-]{3,32}$/.test(username),'Username must be 3–32 characters (letters, digits, dot, underscore, hyphen).');
 const emailRaw=String(input.email||'').trim().toLowerCase(),email=emailRaw||null;
 if(email)insist(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address.');
 const password=String(input.password||'');
 insist(password.length>=8&&password.length<=200,'Password must contain 8–200 characters.');
 const conflictUser=await qOne(env,'SELECT id FROM users WHERE lower(username)=? OR (? IS NOT NULL AND lower(email)=?)',username,email,email);
 insist(!conflictUser,'That username or email is already registered.',409);
 const conflictAlias=await qOne(env,'SELECT alias FROM user_aliases WHERE lower(alias)=?',username);
 insist(!conflictAlias,'That username is reserved.',409);
 const userId=randomUUID(),date=now(),hash=hashPassword(password);
 const writes=await env.DB.batch([
  env.DB.prepare("INSERT INTO users (id,username,email,password_hash,role,disabled,created_at,updated_at) SELECT ?,?,?,?,'user',0,?,? WHERE EXISTS (SELECT 1 FROM invites WHERE code=? AND revoked=0 AND uses<max_uses)").bind(userId,username,email,hash,date,date,code),
  env.DB.prepare('UPDATE invites SET uses=uses+1 WHERE code=? AND revoked=0 AND uses<max_uses AND EXISTS (SELECT 1 FROM users WHERE id=?)').bind(code,userId)
 ]);
 insist(writes[0].meta.changes===1&&writes[1].meta.changes===1,'Invite could not be redeemed. Check code availability.',409);
 return {id:userId,username,email,role:'user'};
}
export async function createInvite(env:any,adminUserId:string,{maxUses=1,note=''}={}){
 const usesLimit=Math.max(1,Math.min(1000,Math.trunc(Number(maxUses)||1)));
 const code=randomBytes(6).toString('base64url').toUpperCase(),createdAt=now();
 await env.DB.prepare('INSERT INTO invites (code,created_by,max_uses,uses,revoked,note,created_at) VALUES (?,?,?,0,0,?,?)').bind(code,adminUserId,usesLimit,String(note||'').trim().slice(0,200),createdAt).run();
 return {code,max_uses:usesLimit,uses:0,revoked:0,note:String(note||'').trim().slice(0,200),created_at:createdAt};
}
export async function revokeInvite(env:any,code:string){
 const res=await env.DB.prepare('UPDATE invites SET revoked=1 WHERE code=?').bind(code).run();
 insist(res.meta.changes===1,'Invite not found.',404);
 return {code,revoked:1};
}
export async function toggleUserDisabled(env:any,targetUserId:string){
 insist(targetUserId!=='admin','Cannot disable the founder admin account.');
 const user=await qOne(env,'SELECT id,username,disabled FROM users WHERE id=?',targetUserId);
 insist(user,'User not found.',404);
 const next=user.disabled?0:1;
 await env.DB.prepare('UPDATE users SET disabled=?,updated_at=? WHERE id=?').bind(next,now(),targetUserId).run();
 if(next)await deleteUserSessions(env,targetUserId);
 return {id:user.id,username:user.username,disabled:next};
}
export async function createPasswordReset(env:any,targetUserId:string){
 const user=await qOne(env,'SELECT id,username FROM users WHERE id=?',targetUserId);
 insist(user,'User not found.',404);
 const token=randomBytes(24).toString('base64url'),createdAt=now(),expiresAt=new Date(Date.now()+86400*1000).toISOString();
 await env.DB.prepare('INSERT INTO password_resets (token,user_id,expires_at,used_at,created_at) VALUES (?,?,?,NULL,?)').bind(token,user.id,expiresAt,createdAt).run();
 return {token,userId:user.id,username:user.username,expiresAt,resetPath:'/reset?token='+encodeURIComponent(token)};
}
export async function completePasswordReset(env:any,token:string,newPassword:string){
 const pw=String(newPassword||'');
 insist(pw.length>=8&&pw.length<=200,'Password must contain 8–200 characters.');
 const row=await qOne(env,'SELECT token,user_id,expires_at,used_at FROM password_resets WHERE token=?',String(token||'').trim());
 insist(row&&!row.used_at&&Date.parse(row.expires_at)>Date.now(),'Reset link is invalid or expired.',400);
 const date=now(),hash=hashPassword(pw);
 const writes=await env.DB.batch([
  env.DB.prepare('UPDATE users SET password_hash=?,updated_at=? WHERE id=? AND EXISTS (SELECT 1 FROM password_resets WHERE token=? AND used_at IS NULL)').bind(hash,date,row.user_id,row.token),
  env.DB.prepare('UPDATE password_resets SET used_at=? WHERE token=? AND used_at IS NULL').bind(date,row.token),
  env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND updated_at=?)').bind(row.user_id,row.user_id,date)
 ]);
 insist(writes[0].meta.changes===1&&writes[1].meta.changes===1,'Reset link was already used.',409);
 const user=await qOne(env,'SELECT id,username,email,role FROM users WHERE id=?',row.user_id);
 return user;
}
export async function recordUsage(env:any,{userId,draftId=null,jobId=null,kind,model=null,inputChars=0,outputChars=0,units=1}:{userId:string;draftId?:string|null;jobId?:string|null;kind:string;model?:string|null;inputChars?:number;outputChars?:number;units?:number}){
 if(!env?.DB||!userId)return;
 try{
  await env.DB.prepare('INSERT INTO usage_events (id,user_id,draft_id,job_id,kind,model,input_chars,output_chars,units,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(randomUUID(),userId,draftId,jobId,kind,model,inputChars,outputChars,units,now()).run();
 }catch(e){
  if(!(e instanceof Problem))console.warn('usage.record_skipped',e instanceof Error?e.message:String(e));
 }
}
export async function adminOverview(env:any){
 const monthStart=new Date().toISOString().slice(0,7)+'-01T00:00:00.000Z';
 const [users,aliases,draftStats,usageAll,usageMonth,invites]=await Promise.all([
  qAll(env,'SELECT id,username,email,role,disabled,created_at FROM users ORDER BY created_at ASC'),
  qAll(env,'SELECT alias,user_id FROM user_aliases ORDER BY alias ASC'),
  qAll(env,'SELECT user_id,count(*) AS drafts,sum(CASE WHEN published_version IS NOT NULL THEN 1 ELSE 0 END) AS published FROM drafts GROUP BY user_id'),
  qAll(env,'SELECT user_id,kind,sum(units) AS units,sum(input_chars) AS input_chars,sum(output_chars) AS output_chars FROM usage_events GROUP BY user_id,kind'),
  qAll(env,'SELECT user_id,kind,sum(units) AS units,sum(input_chars) AS input_chars,sum(output_chars) AS output_chars FROM usage_events WHERE created_at>=? GROUP BY user_id,kind',monthStart),
  qAll(env,'SELECT code,created_by,max_uses,uses,revoked,note,created_at FROM invites ORDER BY created_at DESC')
 ]);
 const summarize=(rowsList:any[],userId:string)=>{
  const s={llmCalls:0,llmChars:0,ttsClips:0,versions:0};
  for(const r of rowsList){
   if(r.user_id!==userId)continue;
   if(r.kind==='llm'){s.llmCalls+=r.units||0;s.llmChars+=(r.input_chars||0)+(r.output_chars||0);}
   else if(r.kind==='tts'){s.ttsClips+=r.units||0;}
   else if(r.kind==='version'){s.versions+=r.units||0;}
  }
  return s;
 };
 return {
  users:users.map((u:any)=>{
   const ds=draftStats.find((d:any)=>d.user_id===u.id)||{drafts:0,published:0};
   return {
    ...u,
    aliases:aliases.filter((a:any)=>a.user_id===u.id).map((a:any)=>a.alias),
    drafts:ds.drafts||0,
    published:ds.published||0,
    monthUsage:summarize(usageMonth,u.id),
    totalUsage:summarize(usageAll,u.id)
   };
  }),
  invites
 };
}
