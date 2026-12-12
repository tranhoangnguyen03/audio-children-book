import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {createServer} from 'node:net';
import {request as httpRequest} from 'node:http';
import {once} from 'node:events';
import {openStore,root} from '../selfhost/storage.mjs';
import {exportLocal,exportRemote,importArchive} from '../selfhost/archive.mjs';
import {story} from '../samples/lantern.mjs';
import {passages} from '../dist/selfhost/story.mjs';
const temp=mkdtempSync(join(tmpdir(),'papercraft-selfhost-')),data=join(temp,'data');
const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
const origin='http://127.0.0.1:'+port,password='fixture-password-not-a-secret',key='fixture-worker-key-not-a-secret';
const auth='Bearer '+password;
const env={...process.env,STUDIO_DATA_DIR:data,STUDIO_PASSWORD:password,STUDIO_WORKER_KEY:key,STUDIO_ORIGIN:origin+',https://studio-alt.example',STUDIO_SITE_URL:origin,STUDIO_SITE_TOKEN:'',PORT:String(port),HOST:'127.0.0.1',STUDIO_API_BASE:'https://fixture.invalid/v1',STUDIO_API_KEY:'fixture-only',STUDIO_MODEL:'fixture',ELEVENLABS_API_KEY:'',FIXTURE_CALLS:join(temp,'calls')};
let server,worker,logs='';
const launch=(args,extra={})=>{const child=spawn(process.execPath,args,{cwd:root,env:{...env,...extra},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);return child;};
async function stop(child){if(!child||child.exitCode!==null)return;const exited=once(child,'exit');child.kill('SIGTERM');await exited;}
async function waitFor(test){for(let i=0;i<150;i++){const result=await test();if(result)return result;await pause(100);}throw Error('Timed out\n'+logs);}
async function start(directory=data){server=launch(['--import','./tests/selfhost-provider.mjs','selfhost/server.mjs'],{STUDIO_DATA_DIR:directory});await waitFor(async()=>{try{return (await fetch(origin+'/api/runtime-config',{headers:{Authorization:auth}})).ok;}catch{return false;}});}
async function api(path,body,headers={}){const response=await fetch(origin+'/api/'+path,{method:body?'POST':'GET',headers:{Authorization:auth,Origin:origin,'Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value;}
async function mcp(name,args){const response=await fetch(origin+'/mcp',{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});const value=await response.json();assert.ok(!value.result.isError,JSON.stringify(value));return JSON.parse(value.result.content[0].text);}
try{
 await start();assert.equal((await fetch(origin+'/api/drafts')).status,401);
 const unauthStudio=await fetch(origin+'/studio.html');assert.equal(unauthStudio.status,401);assert.equal(unauthStudio.headers.get('www-authenticate'),null);
 const badLogin=await fetch(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier:'nguyen',password:'wrong-password-1234',next:'/studio.html'})});
 assert.equal(badLogin.status,401);
 const goodLogin=await fetch(origin+'/login',{method:'POST',redirect:'manual',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier:'nguyen',password,next:'/studio.html'})});
 assert.equal(goodLogin.status,303);const cookie=goodLogin.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie?.startsWith('papercraft_session='));
 assert.equal((await fetch(origin+'/studio.html',{headers:{Cookie:cookie}})).status,200);
 assert.equal((await fetch(origin+'/studio.html',{headers:{Authorization:auth}})).status,200);
 const studioAsset=await fetch(origin+'/studio.js',{headers:{Cookie:cookie}});assert.equal(studioAsset.status,200);
 const studioEtag=studioAsset.headers.get('etag');assert.ok(studioEtag);
 assert.equal((await fetch(origin+'/studio.js',{headers:{Cookie:cookie,'If-None-Match':studioEtag}})).status,304);
 const sendHost=(method,path,headers,body='')=>new Promise((resolve,reject)=>{const r=httpRequest({hostname:'127.0.0.1',port,method,path,headers},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,headers:res.headers}));});r.on('error',reject);r.end(body);});
 assert.equal((await sendHost('GET','/studio.html',{Host:'unknown.invalid'})).status,400);
 assert.equal((await sendHost('GET','/studio.html',{Host:'studio-alt.example'})).status,401);
 assert.equal((await sendHost('POST','/login',{Host:'studio-alt.example',Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},new URLSearchParams({identifier:'nguyen',password,next:'/studio.html'}).toString())).status,403);
 const altLogin=await sendHost('POST','/login',{Host:'studio-alt.example',Origin:'https://studio-alt.example','Content-Type':'application/x-www-form-urlencoded'},new URLSearchParams({identifier:'nguyen',password,next:'/studio.html'}).toString());
 assert.equal(altLogin.status,303);assert.ok(altLogin.headers['set-cookie']?.some(c=>c.includes('; Secure')));
 const forbidden=await fetch(origin+'/api/drafts',{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json',Origin:'https://wrong.invalid'},body:'{}'});assert.equal(forbidden.status,403);
 const draft=await api('drafts',{kind:'traditional',title:'Self-host fixture',idea:'Existing sample used only for portability checks.'});
 const saved=await mcp('save_story_version',{draftId:draft.id,briefRevision:1,baseVersionId:null,story,notes:'Local fixture, unpublished'});
 const originalStory=(await api('versions/'+saved.versionId)).story;
 const recording=readFileSync(join(root,'public/stories/little-red/audio/en-0-0.mp3'));
 const store=openStore(data);for(const p of await passages(story)){await store.BUCKET.put('audio/'+p.hash+'.mp3',recording);store.sqlite.prepare('INSERT OR IGNORE INTO narration VALUES (?,?)').run(p.hash,new Date().toISOString());}store.close();
 const id='selfhost-persisted-edit-001';await api('drafts/'+draft.id+'/jobs',{requestId:id,stage:'edit',page:0,briefRevision:1,versionId:saved.versionId,message:'Change only page 1 background to #dce4ed.'});
 await stop(server);await start();assert.equal((await api('jobs/'+id)).status,'queued');
 worker=launch(['runner/worker.mjs']);const completed=await waitFor(async()=>{const j=await api('jobs/'+id);if(j.status==='failed')throw Error(JSON.stringify(j));return j.status==='complete'&&j;});
 await stop(worker);worker=null;
 assert.equal(completed.state.phase,'done');const revised=await api('drafts/'+draft.id);assert.equal(revised.versions.length,2);assert.equal(revised.published_version,null);
 const version=await api('versions/'+revised.latest_version);const expected=structuredClone(originalStory);expected.pages[0].art.background='#dce4ed';assert.deepEqual(version.story,expected);
 assert.equal(readFileSync(env.FIXTURE_CALLS,'utf8'),'plan\npatch\n','Restart or edit duplicated provider work');
 assert.equal((await api('versions/'+revised.latest_version+'/readiness')).ready,(await passages(story)).length);
 const checks={plot:true,translation:true,visuals:true,interaction:true,narration:true};
 await api('drafts/'+draft.id+'/review',{versionId:revised.latest_version,checks},{'X-Parent-Review':'complete-review'});
 assert.equal((await api('drafts/'+draft.id)).published_version,null);
 await api('drafts/'+draft.id+'/approve',{versionId:revised.latest_version},{'X-Parent-Review':'approve-version'});
 const before=await api('drafts/'+draft.id),catalog=await api('catalog');assert.ok(catalog.stories.some(s=>s.version===revised.latest_version));
 await exportRemote(origin,join(temp,'remote-archive'),{password});
 await stop(server);server=null;
 exportLocal(data,join(temp,'archive'));importArchive(join(temp,'archive'),join(temp,'restored'));importArchive(join(temp,'remote-archive'),join(temp,'remote-restored'));
 assert.throws(()=>importArchive(join(temp,'archive'),join(temp,'restored')),/must not exist/);
 const manifest=JSON.parse(readFileSync(join(temp,'archive/manifest.json'))),hash=manifest.audio[0].hash;
 writeFileSync(join(temp,'archive/audio',hash+'.mp3'),'corrupt');assert.throws(()=>importArchive(join(temp,'archive'),join(temp,'corrupt-restore')),/checksum/);
 await start(join(temp,'restored'));assert.deepEqual(await api('drafts/'+draft.id),before);assert.deepEqual(await api('catalog'),catalog);
 for(const old of before.versions)assert.ok((await api('versions/'+old.id)).story);
 const audio=await fetch(origin+'/api/audio/'+hash+'.mp3',{headers:{Authorization:auth}});assert.deepEqual(Buffer.from(await audio.arrayBuffer()),recording);
 const range=await fetch(origin+'/api/audio/'+hash+'.mp3',{headers:{Authorization:auth,Range:'bytes=5-14'}});assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),recording.subarray(5,15));
 await stop(server);server=null;await start(join(temp,'remote-restored'));assert.deepEqual(await api('drafts/'+draft.id),before);
 console.log('PASS: private standalone HTTP server; queued edit survives server restart; real Node worker/native frames; scoped revision; cached audio; separate review/publication; local and HTTP export/import preserve all versions and publication; audio bytes/ranges; corrupt archive and overwrite rejected. No external providers or production requests.');
}finally{await stop(worker);await stop(server);rmSync(temp,{recursive:true,force:true});}
