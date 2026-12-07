import assert from "node:assert/strict";
import {test} from "node:test";
import {collectEngineeringEvidence,chooseFileSamples,redactEvidence} from "../src/lib/ai/repository-evidence.ts";
import {ENGINEERING_DIMENSIONS,summaryPrompt,organizationPrompt,validateEngineeringSuggestions} from "../src/lib/ai/engineering-analysis.ts";

const sha=i=>String(i).padStart(40,"0");
const blob=(path,i,mode="100644")=>({path,sha:sha(i),mode,type:"blob",size:100});
const tree=[blob("README.md",1),blob("package.json",2),blob("src/main.ts",3),blob("tests/main.test.ts",4),blob(".github/workflows/ci.yml",5),blob("Dockerfile",6),blob("SECURITY.md",7),blob("src/second.ts",8),blob("src/secret.ts",9),blob(".env",10),blob("src/link.ts",11,"120000"),blob("node_modules/module.js",12)];
async function fakeEvidence(depth="detail"){
  const calls=[];
  const evidence=await collectEngineeringEvidence("Owner","Repo","github-secret",depth,async(url,opts)=>{
    const parsed=new URL(url);
    assert.equal(parsed.origin,"https://api.github.com");
    assert.equal(opts.headers.Authorization,"Bearer github-secret");
    assert.equal(opts.redirect,"error");
    calls.push(parsed.pathname);
    const path=parsed.pathname.replace("/repos/Owner/Repo","");
    if(!path)return Response.json({id:1,full_name:"Owner/Repo",default_branch:"main",private:true});
    if(path.startsWith("/git/trees/"))return Response.json({tree,truncated:false});
    if(path.startsWith("/git/blobs/"))return Response.json({encoding:"base64",content:Buffer.from('API_KEY="bad-secret"\nexport const x=1;\n'+"a".repeat(2000)).toString("base64")});
    if(path==="/dependabot/alerts")return new Response(null,{status:403});
    if(path==="/actions/runs")return Response.json({workflow_runs:[{name:"CI",workflow_id:1,id:10,conclusion:"success",head_branch:"main"},{name:"CI",workflow_id:1,id:9,conclusion:"failure",head_branch:"main"}]});
    return Response.json([]);
  });
  return {evidence,calls};
}
test("samples only bounded eligible blobs and never sends obvious credentials",async()=>{
  const {evidence,calls}=await fakeEvidence();
  assert.equal(evidence.files.length,8);
  assert.equal(evidence.alerts,null);
  assert.ok(evidence.limitations.some(s=>s.includes("Dependabot")));
  assert.ok(evidence.files.every(f=>f.excerpt.length<=1100&&f.truncated&&!f.excerpt.includes("bad-secret")));
  assert.ok(!JSON.stringify(evidence).includes("github-secret"));
  assert.ok(!calls.some(c=>[9,10,11,12].some(i=>c.endsWith(sha(i)))));
  assert.equal(evidence.workflows.length,1);
  assert.equal(evidence.workflows[0].conclusion,"success");
  assert.equal(chooseFileSamples(tree,"portfolio").length,4);
  const portfolio=await fakeEvidence("portfolio");
  assert.ok(portfolio.evidence.files.every(f=>f.excerpt.length<=350));
  assert.match(redactEvidence("github_pat_abcdefghijklmnopqrstuv"),/redacted/);
});
test("summary and organization use all engineering dimensions and limit claims",async()=>{
  const {evidence}=await fakeEvidence();
  const summary=summaryPrompt(evidence);
  const organization=organizationPrompt([{id:1,manualStatus:"Not assessed",evidence}]);
  for(const dimension of ENGINEERING_DIMENSIONS){assert.ok(summary.includes(dimension));assert.ok(organization.includes(dimension));}
  assert.match(summary,/untrusted evidence/);
  assert.match(summary,/No code is executed/);
  assert.match(organization,/Null means unavailable/);
});
test("organization enforces observed blockers and does not accept unsupported completion",async()=>{
  const {evidence}=await fakeEvidence();
  const model=JSON.stringify({projects:[{id:1,status:"Completed",priority:5,reason:"Looks done"}]});
  const classify=(e,manualStatus="Not assessed")=>validateEngineeringSuggestions(model,[{id:1,manualStatus,evidence:e}])[0];
  assert.equal(classify(evidence).status,"Not assessed");
  assert.equal(classify(evidence,"Completed").status,"Completed");
  const high=classify({...evidence,alerts:[{number:17,severity:"high",package:"minimatch"}]},"Completed");
  assert.equal(high.status,"Needs attention");assert.equal(high.priority,1);assert.equal(high.confidence,"high");assert.match(high.reason,/#17/);
  assert.equal(classify({...evidence,repository:{...evidence.repository,archived:true}}).status,"On hold");
  assert.equal(classify({...evidence,workflows:[{name:"CI",branch:"main",conclusion:"failure"}]}).status,"Needs attention");
  assert.equal(classify(null).status,"Not assessed");
  assert.throws(()=>validateEngineeringSuggestions(model,[{id:2,manualStatus:"Not assessed",evidence}]),/invalid/);
  assert.throws(()=>validateEngineeringSuggestions('{"projects":[]}',[{id:1,manualStatus:"Not assessed",evidence}]),/every repository/);
});
