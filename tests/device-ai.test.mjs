import assert from "node:assert/strict";
import {test} from "node:test";
import {deviceComplete,testLocalModel,isLocalModel,validateSuggestions,readDeviceSettings,writeDevice} from "../src/lib/ai/device-ai.ts";
import {resolveProvider} from "../src/lib/ai/provider-types.ts";
test("typed providers map to supported adapters without accepting unknown hosts",()=>{
  assert.equal(resolveProvider(" Google Gemini "),"gemini");
  assert.equal(resolveProvider("Ollama Cloud"),"ollama");
  assert.equal(resolveProvider("Claude"),"anthropic");
  assert.equal(resolveProvider("https://example.org"),null);
});
test("device settings are account scoped and local mode rejects cloud models",()=>{
  const storage=new Map();
  globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)};
  writeDevice("Alice","settings",{mode:"local",model:"llama3.2"});
  assert.deepEqual(readDeviceSettings("ALICE"),{mode:"local",model:"llama3.2"});
  assert.deepEqual(readDeviceSettings("Bob"),{mode:"api",model:""});
  assert.equal(isLocalModel("gpt-oss:120b-cloud"),false);
});
test("local inference sends prompt only to loopback, without cookies or API key",async()=>{
  const reply=await deviceComplete("llama3.2",[{role:"user",content:"hello"}],false,async(url,opts)=>{
    assert.equal(url,"http://127.0.0.1:11434/api/chat");
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.redirect,"error");
    assert.deepEqual(JSON.parse(opts.body),{model:"llama3.2",messages:[{role:"user",content:"hello"}],stream:false});
    return Response.json({message:{content:"hi"}});
  });
  assert.equal(reply,"hi");
});
test("organization validates exact repository IDs, statuses and priorities",()=>{
  const good={id:1,status:"In progress",priority:2,reason:"Recent update"};
  assert.deepEqual(validateSuggestions(JSON.stringify({projects:[good]}),[{id:1}]),[good]);
  assert.throws(()=>validateSuggestions(JSON.stringify({projects:[good,{...good}]}),[{id:1},{id:2}]));
  assert.throws(()=>validateSuggestions(JSON.stringify({projects:[{...good,priority:"2"}]}),[{id:1}]));
});
test("installed-model discovery uses loopback and excludes cloud or remote models",async()=>{
  const {discoverLocalModels}=await import("../src/lib/ai/device-ai.ts");
  const result=await discoverLocalModels(async(url,opts)=>{
    assert.equal(url,"http://127.0.0.1:11434/api/tags");
    assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");
    assert.equal(opts.redirect,"error");
    return Response.json({models:[{name:"llama3.2:latest",size:2000000000},{name:"gemma:cloud"},{name:"remote-model",remote_host:"https://ollama.com"},{model:"qwen2.5:7b",size:4000000000}]});
  });
  assert.deepEqual(result,[{name:"llama3.2:latest",size:2000000000},{name:"qwen2.5:7b",size:4000000000}]);
  await assert.rejects(discoverLocalModels(async()=>new Response(null,{status:403})),/blocked/);
});

test("local model test uses a small context and bounded output",async()=>{
  assert.equal(await testLocalModel("llama3.2",async(url,opts)=>{
    assert.equal(url,"http://127.0.0.1:11434/api/chat");
    assert.deepEqual(JSON.parse(opts.body).options,{num_ctx:2048,num_predict:1024});
    assert.equal(JSON.parse(opts.body).think,false);
    return Response.json({message:{content:"OK"}});
  }),"OK");
});
test("local inference exposes Ollama memory errors with actionable guidance",async()=>{
  await assert.rejects(deviceComplete("llama3.2",[],false,async()=>Response.json({error:"model requires more system memory than is available"},{status:500})),/HTTP 500: model requires more system memory.*smaller or quantized model/);
});
test("local inference preserves runner errors and handles non-JSON failures",async()=>{
  await assert.rejects(deviceComplete("llama3.2",[],false,async()=>Response.json({error:"runner process has terminated"},{status:500})),/HTTP 500: runner process has terminated.*Ollama terminal/);
  await assert.rejects(deviceComplete("llama3.2",[],false,async()=>new Response("bad gateway",{status:500})),/HTTP 500.*Ollama terminal/);
});

test("DeepSeek thinking-only test retries with a larger token budget and requires a final answer",async()=>{
  let calls=0;
  const result=await testLocalModel("deepseek-r1:7b",async(url,opts)=>{
    calls++;const body=JSON.parse(opts.body);
    assert.equal(url,"http://127.0.0.1:11434/api/chat");
    assert.equal(body.think,false);
    if(calls===1) return Response.json({message:{content:"",thinking:"I should reply OK."},done_reason:"length"});
    assert.deepEqual(body.options,{num_ctx:4096,num_predict:2048});
    return Response.json({message:{content:"OK",thinking:"Private reasoning."},done_reason:"stop"});
  });
  assert.equal(result,"OK");assert.equal(calls,2);
});
test("older models rejecting thinking control are tested without that setting",async()=>{
  let calls=0;
  assert.equal(await testLocalModel("legacy-model",async(_url,opts)=>{
    calls++;
    if(calls===1) return Response.json({error:"legacy-model does not support thinking"},{status:400});
    assert.ok(!("think" in JSON.parse(opts.body)));
    return Response.json({message:{content:"OK"}});
  }),"OK");
  assert.equal(calls,2);
});
test("reasoning text alone never activates a local model; tagged completed answers are extracted",async()=>{
  let calls=0;
  await assert.rejects(testLocalModel("deepseek-r1:7b",async()=>{
    calls++;return Response.json({message:{content:"<think>Still thinking"},done_reason:"length"});
  }),/before producing a final answer/);
  assert.equal(calls,2);
  assert.equal(await deviceComplete("deepseek-r1:7b",[],false,async()=>Response.json({message:{content:"<think>reasoning</think> OK"}})),"OK");
  await assert.rejects(deviceComplete("deepseek-r1:7b",[],false,async()=>Response.json({message:{content:"",thinking:"reasoning"}})),/before producing a final answer/);
});
test("model test never retries actual server failures",async()=>{
  let calls=0;
  await assert.rejects(testLocalModel("deepseek-r1:7b",async()=>{calls++;return Response.json({error:"model requires more system memory"},{status:500});}),/memory/);
  assert.equal(calls,1);
});
