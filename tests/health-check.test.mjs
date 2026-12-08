import assert from "node:assert/strict";
import {test} from "node:test";
import {evaluateRepositoryHealth,HEALTH_CHECK_VERSION} from "../src/lib/engineering/health-check.ts";
import {collectEngineeringEvidence} from "../src/lib/ai/repository-evidence.ts";

const date=new Date("2026-12-09T00:00:00Z");
const root="https://github.com/Owner/Repo";
const old="2026-10-01T00:00:00Z";
const fresh="2026-12-08T00:00:00Z";
const workflow=(conclusion,branch="main",status="completed")=>({name:"CI",branch,status,conclusion,url:root+"/actions/runs/123"});
const base=()=>({repository:{id:1,name:"Owner/Repo",description:"",language:"TypeScript",branch:"main",archived:false,private:true,pushedAt:old,openIssues:0,url:root},tree:{count:6,complete:true,directories:["src","tests"],tests:["tests/main.test.ts"],workflows:[".github/workflows/ci.yml"],manifests:["package.json"],docs:["README.md"],deployment:[],security:[]},files:[],issues:[],pulls:[],workflows:[workflow("success")],commits:[],releases:[],deployments:[],alerts:[],limitations:[]});
const evaluate=e=>evaluateRepositoryHealth(e,date);
const check=(result,kind)=>result.evidence.find(c=>c.kind===kind);

test("read-only health report includes ten explicit evidence dimensions and never assumes completion",()=>{
  const e=base();
  const report=evaluate(e);
  assert.equal(report.healthVersion,HEALTH_CHECK_VERSION);
  assert.equal(report.evidence.length,10);
  assert.equal(report.status,"Not assessed");
  assert.equal(report.confidence,"low");
  assert.equal(check(report,"tests").state,"observed");
  assert.match(check(report,"tests").detail,/not executed/);
  assert.equal(check(report,"ci").state,"observed");
  assert.equal(check(report,"security").state,"observed");
  assert.match(check(report,"security").detail,/not proof/);
  assert.deepEqual(report,evaluate(e));
  e.releases=[{tag:"v1.0.0",publishedAt:old,prerelease:false}];
  assert.equal(evaluate(e).status,"Not assessed");
});
test("actual critical and high alerts override review and activity; link to the alert",()=>{
  const e=base();
  e.alerts=[{number:8,severity:"high",package:"dependency"},{number:9,severity:"critical",package:"critical-dependency"}];
  e.repository.pushedAt=fresh;
  e.pulls=[{number:4,title:"PR",draft:false,reviewRequested:true}];
  const r=evaluate(e);
  assert.equal(r.status,"Needs attention");
  assert.equal(r.confidence,"high");
  assert.match(check(r,"security").detail,/#9/);
  assert.equal(check(r,"security").url,root+"/security/dependabot/9");
  e.alerts=[{number:10,severity:"moderate",package:"dependency"}];
  assert.equal(evaluate(e).status,"Needs review");
});
test("default branch CI and production deployment errors are strong status signals",()=>{
  const e=base();
  e.workflows=[workflow("failure","feature"),workflow("success")];
  assert.equal(evaluate(e).status,"Not assessed");
  e.workflows=[workflow("failure")];
  assert.equal(evaluate(e).status,"Needs attention");
  e.workflows=[workflow("timed_out")];
  assert.equal(evaluate(e).status,"Needs attention");
  e.workflows=[workflow("cancelled")];
  assert.equal(evaluate(e).status,"Needs review");
  e.workflows=[workflow(null,"main","in_progress")];
  assert.equal(evaluate(e).status,"In progress");
  e.deployments=[{environment:"production",state:"failure"}];
  assert.equal(evaluate(e).status,"Needs attention");
  assert.equal(check(evaluate(e),"deployment").state,"attention");
  e.deployments=[{environment:"preview",state:"failure"}];
  assert.equal(evaluate(e).status,"In progress");
});
test("review, activity and archive statuses are grounded in evidence",()=>{
  const e=base();
  e.repository.pushedAt=fresh;
  assert.equal(evaluate(e).status,"In progress");
  e.issues=[{number:22,title:"Blocker",labels:["blocker"]}];
  assert.equal(evaluate(e).status,"Needs review");
  e.issues=[];
  e.pulls=[{number:4,title:"Draft",draft:true,reviewRequested:true}];
  assert.equal(evaluate(e).status,"In progress");
  e.pulls[0].draft=false;
  assert.equal(evaluate(e).status,"Needs review");
  e.repository.archived=true;
  assert.equal(evaluate(e).status,"On hold");
  assert.equal(evaluate(e).confidence,"high");
});
test("missing permissions and incomplete trees are UNKNOWN, not passing or missing",()=>{
  const e=base();
  e.tree={...e.tree,complete:false,tests:[],docs:[]};
  e.alerts=null;e.workflows=null;e.pulls=null;e.commits=null;e.issues=null;e.releases=null;e.deployments=null;e.repository.pushedAt=null;
  let r=evaluate(e);
  assert.equal(r.status,"Not assessed");
  for(const kind of ["security","ci","deployment","tests","documentation","issues","pulls","activity","release"])assert.equal(check(r,kind).state,"unknown");
  e.tree.complete=true;
  r=evaluate(e);
  assert.equal(check(r,"tests").state,"review");
  assert.equal(check(r,"documentation").state,"review");
  assert.equal(r.status,"Not assessed");
});
test("health collection reads only authorized GitHub records and latest runs; never reads source blobs",async()=>{
  const calls=[];
  const evidence=await collectEngineeringEvidence("Owner","Repo","github-private-token","detail",async(url,options)=>{
    const parsed=new URL(url);
    assert.equal(parsed.origin,"https://api.github.com");
    assert.equal(options.headers.Authorization,"Bearer github-private-token");
    assert.equal(options.redirect,"error");
    calls.push(parsed.pathname);
    const path=parsed.pathname.replace("/repos/Owner/Repo","");
    if(!path)return Response.json({id:1,full_name:"Owner/Repo",private:true,default_branch:"main",pushed_at:old});
    if(path.startsWith("/git/trees/"))return Response.json({tree:[{path:"README.md",type:"blob",mode:"100644",sha:"a".repeat(40),size:100}],truncated:false});
    if(path.startsWith("/git/blobs/"))throw Error("Health check must not request blobs");
    if(path==="/dependabot/alerts")return new Response(null,{status:403});
    if(path==="/actions/runs"){
      assert.equal(parsed.searchParams.get("branch"),"main");
      return Response.json({workflow_runs:[{id:1,workflow_id:4,name:"CI",head_branch:"main",created_at:old,status:"completed",conclusion:"failure"},{id:2,workflow_id:4,name:"CI",head_branch:"main",created_at:fresh,status:"completed",conclusion:"success"},{id:3,workflow_id:4,name:"CI",head_branch:"dev",created_at:fresh,status:"completed",conclusion:"failure"}]});
    }
    return Response.json([]);
  },"",undefined,{includeFileSamples:false});
  assert.equal(evidence.files.length,0);
  assert.equal(evidence.tree.docs[0],"README.md");
  assert.equal(evidence.workflows.length,1);
  assert.equal(evidence.workflows[0].conclusion,"success");
  assert.equal(check(evaluate(evidence),"security").state,"unknown");
  assert.equal(check(evaluate(evidence),"ci").state,"observed");
  assert.ok(!calls.some(p=>p.includes("/git/blobs/")));
  assert.ok(!JSON.stringify(evidence).includes("github-private-token"));
});
