import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(import.meta.dirname,'..');

async function loadModules(){
 const qualityPath=join(root,'dist/selfhost/quality.mjs');
 const storyPath=join(root,'dist/selfhost/story.mjs');
 if(!existsSync(qualityPath)||!existsSync(storyPath)){
  throw Error('Build artifacts missing. Run `npm run build` first.');
 }
 const [quality,story]=await Promise.all([
  import(pathToFileURL(qualityPath).href),
  import(pathToFileURL(storyPath).href)
 ]);
 return {quality,story};
}

function defaultDataDir(){
 if(process.env.STUDIO_DATA_DIR)return resolve(root,process.env.STUDIO_DATA_DIR);
 const prod=join(root,'data/production-2026-12-11');
 if(existsSync(join(prod,'studio.sqlite')))return prod;
 return join(root,'data');
}

export async function inspectAudioInventory(storyMod,story,dataDir){
 const parts=await storyMod.passages(story);
 const unique=[...new Set(parts.map(p=>p.hash))];
 const missingHashes=[];
 const alignMissingHashes=[];
 let totalBytes=0;
 for(const h of unique){
  const mp3=join(dataDir,'audio',h+'.mp3');
  if(!existsSync(mp3))missingHashes.push(h);
  else totalBytes+=statSync(mp3).size;
  const align=join(dataDir,'audio',h+'.align.json');
  if(!existsSync(align))alignMissingHashes.push(h);
 }
 return {
  ready:unique.length-missingHashes.length,
  total:unique.length,
  missingHashes,
  alignMissingHashes,
  totalBytes
 };
}

export async function evaluateVersion(db,dataDir,versionId,mods){
 const {quality,story:storyMod}=mods||await loadModules();
 const row=db.prepare('SELECT v.id,v.draft_id,v.number,v.status,v.story,v.notes,v.created_at,d.title AS draft_title,d.published_version,d.latest_version FROM versions v JOIN drafts d ON d.id=v.draft_id WHERE v.id=?').get(versionId);
 if(!row)throw Error(`Version not found: ${versionId}`);
 const story=JSON.parse(row.story);
 const audio=await inspectAudioInventory(storyMod,story,dataDir);
 const [report,metrics]=await Promise.all([
  quality.assessStory(story,{versionId:row.id,audio}),
  quality.storyMetrics(story)
 ]);
 return {
  draftId:row.draft_id,
  title:row.draft_title,
  versionId:row.id,
  versionNumber:row.number,
  status:row.status,
  isPublished:row.published_version===row.id,
  isLatest:row.latest_version===row.id,
  createdAt:row.created_at,
  audio,
  metrics,
  report
 };
}

export async function runPortfolioAudit({dataDir=defaultDataDir(),includeLatest=false,writeOut=true,outDir}={}){
 const dbPath=join(dataDir,'studio.sqlite');
 if(!existsSync(dbPath))throw Error(`Database not found: ${dbPath}`);
 const mods=await loadModules();
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const drafts=db.prepare('SELECT id,title,published_version,latest_version,updated_at FROM drafts ORDER BY updated_at DESC').all();
  const entries=[];
  for(const d of drafts){
   if(d.published_version){
    entries.push(await evaluateVersion(db,dataDir,d.published_version,mods));
   }
   if(includeLatest&&d.latest_version&&d.latest_version!==d.published_version){
    entries.push(await evaluateVersion(db,dataDir,d.latest_version,mods));
   }
  }
  const date=new Date().toISOString().slice(0,10);
  const summary={
   rubricVersion:mods.quality.RUBRIC_VERSION,
   generatedAt:new Date().toISOString(),
   dataDir,
   includeLatest,
   bookCount:entries.length,
   totals:{
    pages:entries.reduce((n,e)=>n+e.metrics.pageCount,0),
    beats:entries.reduce((n,e)=>n+e.metrics.beatCount,0),
    multiBeatTimed:entries.reduce((n,e)=>n+e.metrics.multiBeatTimedCount,0),
    unboundedTimed:entries.reduce((n,e)=>n+e.metrics.unboundedTimedCount,0),
    ungroupedTimed:entries.reduce((n,e)=>n+e.metrics.ungroupedTimedCount,0),
    missingAudio:entries.reduce((n,e)=>n+e.audio.missingHashes.length,0)
   },
   books:entries
  };
  const markdown=formatPortfolioMarkdown(summary);
  let savedPaths=null;
  if(writeOut){
   const dir=resolve(outDir||join(root,'data/quality',date));
   mkdirSync(dir,{recursive:true,mode:0o700});
   const suffix=includeLatest?'portfolio-with-latest':'portfolio';
   const jsonPath=join(dir,`${suffix}.json`);
   const mdPath=join(dir,`${suffix}.md`);
   writeFileSync(jsonPath,JSON.stringify(summary,null,2)+'\n',{mode:0o600});
   writeFileSync(mdPath,markdown,{mode:0o600});
   savedPaths={jsonPath,mdPath};
  }
  return {summary,markdown,savedPaths};
 }finally{
  db.close();
 }
}

export async function runVersionDiff({dataDir=defaultDataDir(),beforeId,afterId}={}){
 const dbPath=join(dataDir,'studio.sqlite');
 if(!existsSync(dbPath))throw Error(`Database not found: ${dbPath}`);
 const mods=await loadModules();
 const db=new DatabaseSync(dbPath,{readOnly:true});
 try{
  const beforeRow=db.prepare('SELECT id,draft_id,number,story FROM versions WHERE id=?').get(beforeId);
  const afterRow=db.prepare('SELECT id,draft_id,number,story FROM versions WHERE id=?').get(afterId);
  if(!beforeRow)throw Error(`Before version not found: ${beforeId}`);
  if(!afterRow)throw Error(`After version not found: ${afterId}`);
  const beforeStory=JSON.parse(beforeRow.story);
  const afterStory=JSON.parse(afterRow.story);
  const [beforeAudio,afterAudio]=await Promise.all([
   inspectAudioInventory(mods.story,beforeStory,dataDir),
   inspectAudioInventory(mods.story,afterStory,dataDir)
  ]);
  const [beforeReport,afterReport]=await Promise.all([
   mods.quality.assessStory(beforeStory,{versionId:beforeRow.id,audio:beforeAudio}),
   mods.quality.assessStory(afterStory,{versionId:afterRow.id,audio:afterAudio})
  ]);
  const diff=await mods.quality.diffQualityReports(beforeStory,afterStory,beforeReport,afterReport);
  return {
   before:{id:beforeRow.id,number:beforeRow.number,generation:beforeReport.generation,audio:beforeAudio},
   after:{id:afterRow.id,number:afterRow.number,generation:afterReport.generation,audio:afterAudio},
   diff
  };
 }finally{
  db.close();
 }
}

function formatPortfolioMarkdown(summary){
 const lines=[
  `# Quality Tier 1 Portfolio Snapshot (${summary.generatedAt.slice(0,10)} · rubric ${summary.rubricVersion})`,
  '',
  '| Book | Ver | Gen | Pages/Beats | Words (EN/VI) | JSON | Layers/p | Motion | poseGroup | Ungrouped Timed | Multi-Beat+Timed (Explicit/Unbounded) | Cues | Voice | Audio |',
  '| --- | --- | :---: | :---: | :---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: | --- | :---: |'
 ];
 for(const b of summary.books){
  const m=b.metrics;
  const tag=`v${b.versionNumber}${b.isPublished?' (pub)':' (draft)'}`;
  const kb=`${Math.round(m.jsonBytes/1024)} KB`;
  const cueText=m.cueCount?`${m.cueCount} (${m.cueStatus})`:'0';
  const audioText=`${b.audio.ready}/${b.audio.total}`;
  lines.push(`| ${b.title} | ${tag} | ${b.report.generation??'-'} | ${m.pageCount}/${m.beatCount} | ${m.avgWordsEn}/${m.avgWordsVi} | ${kb} | ${m.avgLayersPerPage} | ${m.motionPct}% | ${m.poseGroupLayerCount} | ${m.ungroupedTimedCount} | ${m.multiBeatTimedCount}/${m.unboundedTimedCount} | ${cueText} | ${m.voiceLabel} | ${audioText} |`);
 }
 lines.push('');
 lines.push(`Totals: ${summary.bookCount} versions · ${summary.totals.pages} pages · ${summary.totals.beats} beats · ${summary.totals.multiBeatTimed} explicit / ${summary.totals.unboundedTimed} unbounded multi-beat+timed · ${summary.totals.ungroupedTimed} ungrouped timed · ${summary.totals.missingAudio} missing audio.`);
 lines.push('');
 return lines.join('\n');
}

function parseFlags(argv){
 const pos=[];const flags={};
 for(let i=0;i<argv.length;i++){
  const arg=argv[i];
  if(arg.startsWith('--')){
   const key=arg.slice(2);
   const next=argv[i+1];
   if(!next||next.startsWith('--')){flags[key]=true;}
   else{flags[key]=next;i++;}
  }else pos.push(arg);
 }
 return {pos,flags};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {pos,flags}=parseFlags(process.argv.slice(2));
 const cmd=pos[0]||'portfolio';
 const dataDir=flags.db?dirname(resolve(flags.db)):flags.dir?resolve(flags.dir):defaultDataDir();
 if(cmd==='portfolio'){
  const res=await runPortfolioAudit({dataDir,includeLatest:!!flags['include-latest'],writeOut:!flags['no-write'],outDir:flags.out});
  if(flags.json)console.log(JSON.stringify(res.summary,null,2));
  else{
   console.log(res.markdown);
   if(res.savedPaths)console.log(`Saved: ${res.savedPaths.mdPath}\n       ${res.savedPaths.jsonPath}`);
  }
 }else if(cmd==='diff'){
  const [beforeId,afterId]=[pos[1],pos[2]];
  if(!beforeId||!afterId){console.error('Usage: node runner/quality.mjs diff <beforeVersionId> <afterVersionId> [--dir <dataDir>]');process.exit(1);}
  const res=await runVersionDiff({dataDir,beforeId,afterId});
  console.log(JSON.stringify(res,null,2));
 }else if(cmd==='version'){
  const versionId=pos[1];
  if(!versionId){console.error('Usage: node runner/quality.mjs version <versionId> [--dir <dataDir>]');process.exit(1);}
  const db=new DatabaseSync(join(dataDir,'studio.sqlite'),{readOnly:true});
  try{
   const res=await evaluateVersion(db,dataDir,versionId);
   console.log(JSON.stringify(res,null,2));
  }finally{db.close();}
 }else{
  console.error('Unknown command. Use: portfolio | diff | version');
  process.exit(1);
 }
}
