import test from "node:test";
import assert from "node:assert/strict";
import {portfolioSignature,restorePortfolio,runPortfolio,SmallerBatchError} from "../src/lib/ai/portfolio-run.ts";
import {PORTFOLIO_BATCH_SIZE} from "../src/lib/ai/engineering-analysis.ts";
const repos=Array.from({length:78},(_,i)=>({id:i+1,fullName:"owner/repo-"+i,status:"Not assessed",pushedAt:"2026-12-08"}));
const result=batch=>batch.map(r=>({id:r.id,status:"In progress",reason:"Sampled evidence",priority:3,confidence:"medium",coverage:"sampled",source:"ai"}));
test("78 repositories complete in 13 bounded requests, final usage only on last batch",async()=>{
 const calls=[];const progress=[];
 const projects=await runPortfolio(repos,PORTFOLIO_BATCH_SIZE,[],async(batch,final)=>{calls.push({size:batch.length,final});return result(batch);},p=>progress.push(p.length));
 assert.equal(projects.length,78);assert.equal(calls.length,13);assert.ok(calls.every(c=>c.size===6));assert.equal(calls.filter(c=>c.final).length,1);assert.equal(progress.at(-1),78);
});
test("HTTP 502 after 24 repos preserves successes; retry skips those batches",async()=>{
 let checkpoint;let calls=0;
 const signature=portfolioSignature(repos,"openrouter:model");
 await assert.rejects(runPortfolio(repos,6,[],async(batch)=>{if(++calls===5)throw new Error("HTTP 502");return result(batch);},projects=>checkpoint={signature,projects}),/502/);
 assert.equal(checkpoint.projects.length,24);
 const initial=restorePortfolio(checkpoint,signature,repos);
 const resumed=await runPortfolio(repos,6,initial,async(batch)=>{assert.ok(batch[0].id>=25);return result(batch);},()=>{});
 assert.equal(resumed.length,78);assert.equal(new Set(resumed.map(p=>p.id)).size,78);
 assert.deepEqual(restorePortfolio(checkpoint,portfolioSignature(repos,"other:model"),repos),[]);
});
test("malformed or duplicate batch is rejected before checkpoint advances",async()=>{
 let done=0;
 await assert.rejects(runPortfolio(repos.slice(0,2),2,[],async()=>[result(repos)[0],result(repos)[0]],p=>done=p.length),/Incomplete/);
 assert.equal(done,0);
});

test("transient inference failure shrinks batch and finishes all 78 without duplicating successful work",async()=>{
 const successes=[];const calls=[];const finals=[];const progress=[];
 const projects=await runPortfolio(repos,6,result(repos.slice(0,18)),async(batch,final)=>{
  calls.push(batch.length);
  if(batch.length>2)throw new SmallerBatchError("Inference timeout");
  successes.push(...batch.map(r=>r.id));if(final)finals.push(batch[0].id);
  return result(batch);
 },p=>progress.push(p.length));
 assert.deepEqual(calls.slice(0,3),[6,3,1]);
 assert.equal(projects.length,78);assert.equal(new Set(successes).size,60);
 assert.equal(successes.length,60);assert.deepEqual(finals,[78]);assert.equal(progress.at(-1),78);
});
test("persistent single-repo transport failure stops and preserves checkpoint",async()=>{
 let done=0;
 await assert.rejects(runPortfolio(repos,6,result(repos.slice(0,18)),async()=>{throw new SmallerBatchError("Network unavailable");},p=>done=p.length),/Network unavailable/);
 assert.equal(done,18);
});
