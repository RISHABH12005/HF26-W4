import assert from "node:assert/strict";
import {test} from "node:test";
import {attachChatEvidence,buildChatMessages,rankChatPaths,retrievalQuestion,splitChatReply} from "../src/lib/ai/chat-grounding.ts";
import {chooseFileSamples,collectEngineeringEvidence,collectEngineeringFileIndex} from "../src/lib/ai/repository-evidence.ts";
import {loadDeviceEngineeringEvidence} from "../src/lib/ai/device-ai.ts";

const sha=i=>String(i).padStart(40,"0");
const blob=(path,i,mode="100644")=>({path,sha:sha(i),mode,type:"blob",size:5000});
const tree=[blob("README.md",1),blob("src/main.ts",2),blob("src/auth/login.ts",3),blob(".github/workflows/ci.yml",4),blob("config/server.yaml",5),blob("src/private-key.ts",6),blob("src/symlink.ts",7,"120000"),blob("src/feature.ts",8),blob("package.json",9)];
const calls=[];
const fetcher=async(url,opts)=>{
  const parsed=new URL(url);
  assert.equal(parsed.origin,"https://api.github.com");
  assert.equal(opts.redirect,"error");
  calls.push(parsed.pathname);
  if(parsed.pathname==="/repos/Owner/Repo")return Response.json({id:1,full_name:"Owner/Repo",default_branch:"main"});
  if(parsed.pathname.includes("/git/trees/"))return Response.json({tree,truncated:false});
  if(parsed.pathname.includes("/git/blobs/"))return Response.json({encoding:"base64",content:Buffer.from("a".repeat(2500)+"\nfunction authenticate(){ /* relevant implementation */ }\n"+"z".repeat(2200)).toString("base64")});
  if(parsed.pathname.includes("/dependabot/alerts"))return new Response(null,{status:403});
  if(parsed.pathname.includes("/actions/runs"))return Response.json({workflow_runs:[]});
  return Response.json([]);
};
test("specific files and engineering terms rank ahead of generic source samples",()=>{
  assert.equal(rankChatPaths(tree.map(f=>f.path),"Explain config/server.yaml")[0],"config/server.yaml");
  assert.equal(rankChatPaths(tree.map(f=>f.path),"Why is authentication failing?")[0],"src/auth/login.ts");
  assert.equal(rankChatPaths(tree.map(f=>f.path),"Explain CI pipeline")[0],".github/workflows/ci.yml");
  const selected=chooseFileSamples(tree,"detail","Explain config/server.yaml, src/private-key.ts, src/symlink.ts");
  assert.equal(selected[0].path,"config/server.yaml");
  assert.ok(selected.length<=8);
  assert.ok(!selected.some(f=>[6,7].some(i=>f.sha===sha(i))));
});
test("cloud collection focuses excerpts on matching terms; evidence footer uses actual sampled paths",async()=>{
  const evidence=await collectEngineeringEvidence("Owner","Repo","test-token","detail",fetcher,"Explain src/auth/login.ts authenticate");
  assert.equal(evidence.files[0].path,"src/auth/login.ts");
  assert.match(evidence.files[0].excerpt,/function authenticate/);
  assert.ok(evidence.files[0].excerpt.length<=1800);
  assert.equal(evidence.alerts,null);
  const reply=attachChatEvidence("Answer from the model",evidence);
  const split=splitChatReply(reply);
  assert.equal(split.answer,"Answer from the model");
  assert.match(split.evidence,/https:\/\/github.com\/Owner\/Repo\/blob\/main\/src\/auth\/login.ts/);
  assert.match(split.evidence,/security alerts unavailable/);
});
test("follow-up questions and bounded conversation context use current evidence, not previous claims",async()=>{
  const evidence=await collectEngineeringEvidence("Owner","Repo","test-token","detail",fetcher,"CI");
  const old=[{role:"user",content:"Why did the CI pipeline fail?"},{role:"assistant",content:attachChatEvidence("A prior guess",evidence)}];
  assert.match(retrievalQuestion(old,"why?"),/CI pipeline/);
  assert.equal(retrievalQuestion(old,"Review config/server.yaml"),"Review config/server.yaml");
  const messages=buildChatMessages(evidence,old,"How do I fix it?");
  assert.match(messages[0].content,/untrusted data/);
  assert.match(messages[0].content,/Prior assistant answers are not evidence/);
  assert.match(messages[0].content,/job logs are not included/);
  assert.equal(messages[2].content,"A prior guess");
  assert.match(messages.at(-1).content,/LATEST USER QUESTION:\nHow do I fix it\?/);
  assert.match(messages.at(-1).content,/CURRENT REPOSITORY EVIDENCE/);
});
test("local retrieval sends only eligible selected paths, never the question or chat history",async()=>{
  const index=await collectEngineeringFileIndex("Owner","Repo","test-token",fetcher);
  assert.ok(!index.paths.includes("src/private-key.ts"));
  assert.ok(!index.paths.includes("src/symlink.ts"));
  const requestBodies=[];
  const question="Explain config/server.yaml with private discussion not for server";
  const evidence=await loadDeviceEngineeringEvidence({id:1,fullName:"Owner/Repo"},"detail",question,async(url,opts)=>{
    assert.equal(url,"/api/repositories/engineering-evidence");
    const body=JSON.parse(opts.body);requestBodies.push(body);
    if(body.depth==="paths")return Response.json(index);
    return Response.json({evidence:{repository:{id:1}}});
  });
  assert.equal(evidence.repository.id,1);
  assert.deepEqual(requestBodies[0],{owner:"Owner",repo:"Repo",depth:"paths"});
  assert.ok(requestBodies[1].paths.includes("config/server.yaml"));
  assert.ok(!JSON.stringify(requestBodies).includes("private discussion"));
  const chosen=chooseFileSamples(tree,"detail","",["src/symlink.ts","src/private-key.ts","config/server.yaml"]);
  assert.equal(chosen[0].path,"config/server.yaml");
  assert.ok(chosen.every(f=>f.sha!==sha(6)&&f.sha!==sha(7)));
});
