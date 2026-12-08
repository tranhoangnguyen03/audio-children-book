// Preserve existing review ranges, then fit remaining pages into five rounds.
export function batchPlan(total,version,studio={}){
 const plan=[];let page=0;
 const saved=studio.decisions?.batches?.status==='outdated'?0:Math.min(total,version?.story?.pages?.length||0);
 const records=Object.entries(studio.batchQA||{}).filter(([key])=>key===version?.id||key.startsWith(version?.id+':')).map(([,value])=>value);
 while(page<saved){const prior=records.find(r=>r.page===page);const count=Math.min(prior?.count||2,saved-page);plan.push({page,count});page+=count;}
 while(page<total){const size=Math.max(2,Math.ceil((total-page)/Math.max(1,5-plan.length)));const count=Math.min(size,total-page);plan.push({page,count});page+=count;}
 return plan;
}
