import assert from 'node:assert/strict';
import {batchPlan} from '../public/batches.js';
for(let total=1;total<=24;total++){
 const plan=batchPlan(total,null);assert.ok(plan.length<=5);
 assert.deepEqual(plan.flatMap(b=>Array.from({length:b.count},(_,i)=>b.page+i)),Array.from({length:total},(_,i)=>i));
 let version={id:'v',story:{pages:[]}},studio={batchQA:{}};
 for(const batch of plan){
  assert.deepEqual(batchPlan(total,version,studio).find(b=>b.page===batch.page),batch);
  version.story.pages.push(...Array(batch.count).fill({}));studio.batchQA['v:'+batch.page]={...batch};
 }
}
const prior={id:'v',story:{pages:Array(4).fill({})}},studio={batchQA:{'v:0':{page:0,count:2},'v:2':{page:2,count:2}}};
assert.deepEqual(batchPlan(20,prior,studio),[{page:0,count:2},{page:2,count:2},{page:4,count:6},{page:10,count:5},{page:15,count:5}]);
assert.deepEqual(batchPlan(11,{id:'v',story:{pages:Array(2).fill({})}},{decisions:{batches:{status:'outdated'}},batchQA:{'v:0':{page:0,count:2}}})[0],{page:0,count:2});
console.log('PASS: 1–24 pages fit within five rounds, stable saved ranges, and remaining rounds adapt around existing work.');
