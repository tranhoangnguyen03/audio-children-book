import {mkdirSync,existsSync,readFileSync,writeFileSync,rmSync,renameSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {openStore,root} from './storage.mjs';
const requiredTables=['drafts','versions','feedback','narration'];
const tables=['users','user_aliases','invites','drafts','versions','feedback','narration','usage_events'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validHash=hash=>typeof hash==='string'&&/^[0-9a-f]{64}$/.test(hash);
function destination(path){const dest=resolve(path);if(existsSync(dest))throw Error('Destination must not exist: '+dest);mkdirSync(dirname(dest),{recursive:true});const temp=dest+'.partial-'+randomUUID();mkdirSync(join(temp,'audio'),{recursive:true,mode:0o700});return {dest,temp};}
function finish(bundle,out){writeFileSync(join(out.temp,'manifest.json'),JSON.stringify(bundle,null,2),{mode:0o600});renameSync(out.temp,out.dest);return out.dest;}
export function exportLocal(dataDir,target){
 if(!existsSync(join(dataDir,'studio.sqlite')))throw Error('No database found in source directory.');
 const out=destination(target),store=openStore(dataDir);
 try{
  store.sqlite.exec('BEGIN');
  if(store.sqlite.prepare("SELECT count(*) AS n FROM studio_jobs WHERE status IN ('queued','running')").get().n)throw Error('Finish or stop pending jobs before export. In-flight jobs are not portable.');
  const hasUsers=store.sqlite.prepare('SELECT count(*) AS n FROM users').get().n>0;
  const exportTables=hasUsers?tables:requiredTables;
  const bundle={format:'papercraft-workspace',version:hasUsers?2:1,createdAt:new Date().toISOString(),tables:Object.fromEntries(exportTables.map(t=>[t,store.sqlite.prepare('SELECT * FROM '+t).all()])),audio:[]};
  for(const {hash} of bundle.tables.narration){if(!validHash(hash))throw Error('Invalid recording hash');const bytes=readFileSync(join(dataDir,'audio',hash+'.mp3'));writeFileSync(join(out.temp,'audio',hash+'.mp3'),bytes,{mode:0o600});bundle.audio.push({hash,sha256:digest(bytes),size:bytes.length});}
  store.sqlite.exec('COMMIT');return finish(bundle,out);
 }catch(e){rmSync(out.temp,{recursive:true,force:true});throw e;}finally{store.close();}
}
export function importArchive(source,target){
 const bundle=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
 if(bundle.format!=='papercraft-workspace'||![1,2].includes(bundle.version)||!bundle.tables||!Array.isArray(bundle.audio))throw Error('Unsupported archive');
 const expectedTables=bundle.version===2?tables:requiredTables;
 for(const table of expectedTables)if(!Array.isArray(bundle.tables[table]))throw Error('Missing table '+table);
 if(Object.keys(bundle.tables).some(t=>!expectedTables.includes(t)))throw Error('Unexpected table in archive');
 const importTables=expectedTables;
 const audio=new Map();for(const entry of bundle.audio){if(!validHash(entry.hash)||audio.has(entry.hash))throw Error('Invalid or duplicate audio entry');const bytes=readFileSync(join(source,'audio',entry.hash+'.mp3'));if(bytes.length!==entry.size||digest(bytes)!==entry.sha256)throw Error('Audio checksum failed: '+entry.hash);audio.set(entry.hash,bytes);}
 for(const row of bundle.tables.narration)if(!audio.has(row.hash))throw Error('Missing cached recording: '+row.hash);
 const out=destination(target);let store;
 try{
  store=openStore(out.temp);store.sqlite.exec('BEGIN; PRAGMA defer_foreign_keys=ON;');
  for(const table of importTables){const info=store.sqlite.prepare('PRAGMA table_info('+table+')').all(),columns=info.map(c=>c.name);for(const row of bundle.tables[table]){
   if(Object.keys(row).some(k=>!columns.includes(k))||info.some(c=>!(c.name in row)&&(bundle.version===2||(c.notnull&&c.dflt_value===null))))throw Error('Invalid columns in '+table);
   const present=columns.filter(k=>k in row);
   store.sqlite.prepare('INSERT INTO '+table+' ('+present.join(',')+') VALUES ('+present.map(()=>'?').join(',')+')').run(...present.map(k=>row[k]));
  }}
  if(Array.isArray(bundle.tables.users)){
   const orphan=store.sqlite.prepare('SELECT d.id FROM drafts d WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=d.user_id)').get();
   if(orphan)throw Error('Draft references missing user: '+orphan.id);
  }else{
   const nonAdmin=store.sqlite.prepare("SELECT id FROM drafts WHERE user_id!='admin'").get();
   if(nonAdmin)throw Error('Legacy archive cannot restore non-admin drafts without users table');
  }
  // Draft version pointers have no SQL foreign key; check them explicitly before accepting the archive.
  const bad=store.sqlite.prepare('SELECT id FROM drafts d WHERE (latest_version IS NOT NULL AND NOT EXISTS(SELECT 1 FROM versions v WHERE v.id=d.latest_version AND v.draft_id=d.id)) OR (published_version IS NOT NULL AND NOT EXISTS(SELECT 1 FROM versions v WHERE v.id=d.published_version AND v.draft_id=d.id))').get();
  if(bad)throw Error('Invalid saved version reference');
  for(const [hash,bytes] of audio)writeFileSync(join(out.temp,'audio',hash+'.mp3'),bytes,{mode:0o600});
  store.sqlite.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE);');store.close();store=null;
  renameSync(out.temp,out.dest);return out.dest;
 }catch(e){store?.close();rmSync(out.temp,{recursive:true,force:true});throw e;}
}
// Read-only bridge for an existing Sites installation. Never invoked by startup/tests.
// Caller must stop editing/generation during export. Credentials come only from the environment.
export async function exportRemote(origin,target,{siteToken,password}={}){
 const base=new URL(origin);if(!['https:','http:'].includes(base.protocol)||base.username||base.password||(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname)))throw Error('Use HTTPS for a remote source');
 const headers={...(siteToken?{'OAI-Sites-Authorization':'Bearer '+siteToken}:{}),...(password?{Authorization:'Bearer '+password}:{})};
 const get=async path=>{const response=await fetch(new URL('/api/'+path,base),{headers,redirect:'error'});if(!response.ok)throw Error('Export read failed: '+response.status+' '+path);return response;};
 const out=destination(target);
 try{
  const bundle={format:'papercraft-workspace',version:1,createdAt:new Date().toISOString(),tables:{drafts:[],versions:[],feedback:[],narration:[]},audio:[]},seen=new Set();
  const listed=await (await get('drafts')).json();
  for(const item of listed){
   const d=await (await get('drafts/'+item.id)).json(),job=await (await get('drafts/'+item.id+'/jobs')).json();
   if(job&&['queued','running'].includes(job.status))throw Error('Finish jobs before export: '+item.id);
   const {versions,feedback,brief,...row}=d;bundle.tables.drafts.push({...row,brief:JSON.stringify(brief)});bundle.tables.feedback.push(...feedback);
   for(const summary of versions){const v=await (await get('versions/'+summary.id)).json();const {audio,story,review,...version}=v;bundle.tables.versions.push({...version,story:JSON.stringify(story),review:review?JSON.stringify(review):null});
    // Only cached recordings are transferred; missing narration stays missing.
    const missing=new Set(audio.missing.map(p=>p.hash));
    for(const part of audio.parts){if(missing.has(part.hash)||seen.has(part.hash))continue;if(!validHash(part.hash))throw Error('Invalid recording hash');seen.add(part.hash);const bytes=Buffer.from(await (await get('audio/'+part.hash+'.mp3')).arrayBuffer());writeFileSync(join(out.temp,'audio',part.hash+'.mp3'),bytes,{mode:0o600});bundle.audio.push({hash:part.hash,sha256:digest(bytes),size:bytes.length});bundle.tables.narration.push({hash:part.hash,created_at:bundle.createdAt});}
   }
   if(JSON.stringify(await (await get('drafts/'+item.id)).json())!==JSON.stringify(d))throw Error('Draft changed during export; retry while source is idle.');
  }
  if(JSON.stringify(await (await get('drafts')).json())!==JSON.stringify(listed))throw Error('Draft list changed during export.');
  return finish(bundle,out);
 }catch(e){rmSync(out.temp,{recursive:true,force:true});throw e;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [action,source,target]=process.argv.slice(2);
 if(action==='export'&&source)console.log(exportLocal(resolve(process.env.STUDIO_DATA_DIR||join(root,'data')),source));
 else if(action==='import'&&source&&target)console.log(importArchive(resolve(source),target));
 else if(action==='export-url'&&source&&target)console.log(await exportRemote(source,target,{siteToken:process.env.STUDIO_EXPORT_SITE_TOKEN,password:process.env.STUDIO_EXPORT_PASSWORD}));
 else throw Error('Usage: archive.mjs export OUTPUT | import ARCHIVE NEW_DATA_DIR | export-url ORIGIN OUTPUT');
}
