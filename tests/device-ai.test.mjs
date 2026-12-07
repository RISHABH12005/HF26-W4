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
    assert.deepEqual(JSON.parse(opts.body).options,{num_ctx:2048,num_predict:128});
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
