import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,readdirSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
export const root=resolve(import.meta.dirname,'..');
export function openStore(directory){
 const dir=resolve(directory);mkdirSync(dir,{recursive:true,mode:0o700});
 const sqlite=new DatabaseSync(join(dir,'studio.sqlite'));
 sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
 sqlite.exec('CREATE TABLE IF NOT EXISTS selfhost_migrations (name TEXT PRIMARY KEY)');
 for(const name of readdirSync(join(root,'drizzle')).filter(n=>n.endsWith('.sql')).sort()){
  if(sqlite.prepare('SELECT name FROM selfhost_migrations WHERE name=?').get(name))continue;
  sqlite.exec('BEGIN IMMEDIATE');try{sqlite.exec(readFileSync(join(root,'drizzle',name),'utf8'));sqlite.prepare('INSERT INTO selfhost_migrations VALUES (?)').run(name);sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}
 }
 // Statements are deliberately lazy: D1 batch() must execute all writes inside one transaction.
 const prepare=(sql,params=[])=>({bind(...p){return prepare(sql,p);},first(){return Promise.resolve(sqlite.prepare(sql).get(...params)||null);},all(){return Promise.resolve({results:sqlite.prepare(sql).all(...params)});},run(){return Promise.resolve(this.execute());},execute(){return {meta:sqlite.prepare(sql).run(...params)};}});
 const DB={prepare,async batch(ops){sqlite.exec('BEGIN IMMEDIATE');try{const values=ops.map(op=>op.execute());sqlite.exec('COMMIT');return values;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const audio=join(dir,'audio');mkdirSync(audio,{recursive:true,mode:0o700});
 const fileFor=key=>{if(!/^audio\/[0-9a-f]{64}\.(?:mp3|align\.json)$/.test(key))throw Error('Invalid audio key');return join(dir,key);};
 const BUCKET={async put(key,value){const file=fileFor(key),temp=file+'.'+randomUUID()+'.tmp';writeFileSync(temp,typeof value==='string'?Buffer.from(value,'utf8'):Buffer.from(value),{mode:0o600});renameSync(temp,file);},async get(key,{range}={}){
  const file=fileFor(key);if(!existsSync(file))return null;const bytes=readFileSync(file),size=bytes.length;
  const object={body:bytes,size,httpEtag:'"'+key.slice(6)+'-'+size+'"',text(){return Promise.resolve(bytes.toString('utf8'));},arrayBuffer(){return Promise.resolve(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));}};
  const header=range?.get('range');if(!header)return object;
  const match=/^bytes=(\d*)-(\d*)$/.exec(header);if(!match||(!match[1]&&!match[2]))return object;
  const offset=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]?(match[2]?Math.min(Number(match[2]),size-1):size-1):size-1;
  if(offset>=size||end<offset)throw Object.assign(Error('Range not satisfiable'),{status:416,size});
  return {...object,body:bytes.subarray(offset,end+1),range:{offset,length:end-offset+1}};
 }};
 return {DB,BUCKET,sqlite,dir,close(){sqlite.close();}};
}
