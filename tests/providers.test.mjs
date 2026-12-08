import assert from "node:assert/strict";
import { test } from "node:test";
import { complete, discoverModels, verifyProvider, getQuota } from "../src/lib/ai/provider-client.ts";
import { percentage, isProvider } from "../src/lib/ai/provider-types.ts";
const apiKey="test-only-not-a-real-api-key";
const message=[{role:"user",content:"test"}];
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
test("all eight provider adapters send only to the intended host, selected model and authentication scheme",async()=>{
  const cases=[
    ["ollama","https://ollama.com/api/chat",{message:{content:"ok"},prompt_eval_count:5,eval_count:2}],
    ["anthropic","https://api.anthropic.com/v1/messages",{content:[{type:"text",text:"ok"}],usage:{input_tokens:5,output_tokens:2}}],
    ["gemini","https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent",{candidates:[{content:{parts:[{text:"private thinking",thought:true},{text:"ok"}]}}],usageMetadata:{promptTokenCount:5,candidatesTokenCount:2}}],
    ...[["openai","https://api.openai.com/v1"],["openrouter","https://openrouter.ai/api/v1"],["groq","https://api.groq.com/openai/v1"],["deepseek","https://api.deepseek.com/v1"],["mistral","https://api.mistral.ai/v1"]].map(([p,url])=>[p,url+"/chat/completions",{choices:[{message:{content:"ok"}}],usage:{prompt_tokens:5,completion_tokens:2}}])
  ];
  for (const [provider,url,body] of cases) {
    const result=await complete({githubId:1,provider,apiKey,model:"test-model"},message,{},async (u,options)=>{
      assert.equal(u,url);assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
      const payload=JSON.parse(options.body);
      if(provider!=="gemini")assert.equal(payload.model,"test-model");
      assert.equal(options.headers[provider==="anthropic"?"x-api-key":provider==="gemini"?"x-goog-api-key":"Authorization"],provider==="anthropic"||provider==="gemini"?apiKey:"Bearer "+apiKey);
      assert.ok(!options.body.includes(apiKey));return response(body);
    });
    assert.deepEqual(result,{text:"ok",model:"test-model",inputTokens:5,outputTokens:2});
  }
});
test("invalid keys use authenticated endpoints and provider failures do not trigger fallback",async()=>{
  for(const [provider,url] of [["ollama","https://ollama.com/api/balance"],["openrouter","https://openrouter.ai/api/v1/key"]]) {
    await assert.rejects(verifyProvider(provider,apiKey,async u=>{assert.equal(u,url);return response({},401);}),e=>e.status===403);
  }
  let calls=0;
  await assert.rejects(complete({githubId:1,provider:"ollama",apiKey,model:"chosen"},message,{},async()=>{calls++;return response({error:apiKey},402);}),e=>e.status===402&&!e.message.includes(apiKey));
  assert.equal(calls,1);
  assert.equal(isProvider("https://evil.example"),false);
});
test("catalog candidates filter non-text models and label only known free pricing",async()=>{
  const list=await discoverModels("openrouter",apiKey,async()=>response({data:[
    {id:"free/model",pricing:{prompt:"0",completion:"0"},architecture:{output_modalities:["text"]}},
    {id:"paid/model",pricing:{prompt:"0.1",completion:"0"}},
    {id:"image-model",architecture:{output_modalities:["image"]}},
    {id:apiKey}
  ]}));
  assert.deepEqual(list,[{id:"free/model",billing:"Free model"},{id:"paid/model",billing:"Paid"}]);
});
test("quota percentages are real balances, and unknown limits stay unknown",async()=>{
  const quota=await getQuota("openrouter",apiKey,async()=>response({data:{limit:10,limit_remaining:7.5}}));
  assert.equal(quota[0].percent,25);
  assert.equal((await getQuota("openrouter",apiKey,async()=>response({data:{limit:null,limit_remaining:null}})))[0].percent,null);
  assert.deepEqual(await getQuota("openai",apiKey),[]);
  assert.equal(percentage(3,12),25);assert.equal(percentage(0,0),null);
});
test("model output redacts accidental credential echoes",async()=>{
  const output=await complete({githubId:1,provider:"ollama",apiKey,model:"chosen"},message,{},async()=>response({message:{content:"echo "+apiKey}}));
  assert.equal(output.text,"echo [redacted]");
});

test("provider 401 is distinguished from 403 and policy errors do not expose raw details",async()=>{
  const connection={githubId:1,provider:"openrouter",apiKey,model:"chosen"};
  for(const [status,body,pattern,category] of [
    [401,{error:{message:"private "+apiKey}},/rejected the API key.*HTTP 401/,"authentication"],
    [403,{error:{message:"Request blocked by guardrail: "+apiKey}},/blocked this AI request under a provider or account policy/,"policy"],
    [403,{error:{message:"No endpoints found matching your data privacy policy"}},/data privacy or retention policy/,"privacy"],
    [403,{error:{message:"Country not supported"}},/request region/,"region"],
    [403,{error:{message:"access denied "+apiKey}},/refused this request.*HTTP 403/,"access"],
    [404,{error:{message:"model not found"}},/does not support this model/,"unsupported"]
  ]) {
    let calls=0;
    await assert.rejects(complete(connection,message,{},async()=>{calls++;return response(body,status);}),e=>pattern.test(e.message)&&e.upstreamStatus===status&&e.category===category&&!e.message.includes(apiKey));
    assert.equal(calls,status===401?2:1);
  }
});

test("OpenRouter verifies the saved key after model authentication failure without retrying inference",async()=>{
  for (const [keyBody,keyStatus,pattern,category] of [
    [{data:{label:"valid-key"}},200,/API key is valid.*model request was rejected/,"model-authentication"],
    [{error:{message:"expired"}},401,/rejected the API key/,"authentication"],
    [{error:{message:"temporarily unavailable"}},503,/key verification is currently unavailable/,"authentication-unknown"],
    [{},200,/key verification is currently unavailable/,"authentication-unknown"],
  ]) {
    const calls=[];
    await assert.rejects(complete({githubId:1,provider:"openrouter",apiKey,model:"chosen"},message,{},async(url,options)=>{
      calls.push(url);
      assert.equal(options.headers.Authorization,"Bearer "+apiKey);
      assert.equal(options.redirect,"error");
      if(url.endsWith("/key")) {assert.equal(options.method,"GET");assert.equal(options.body,undefined);return response(keyBody,keyStatus);}
      return response({error:{message:"private "+apiKey}},401);
    }),e=>pattern.test(e.message)&&e.category===category&&!e.message.includes(apiKey));
    assert.deepEqual(calls,["https://openrouter.ai/api/v1/chat/completions","https://openrouter.ai/api/v1/key"]);
  }
});

test("reasoning-only responses are classified as empty; structured final text is accepted",async()=>{
  const conn={githubId:1,provider:"openrouter",model:"test-model",apiKey};
  for(const content of ["", "<think>reasoning only</think>","<think>unfinished"]){
    await assert.rejects(complete(conn,message,{},async()=>response({choices:[{message:{content,reasoning:"private"}}]})),e=>e.category==="empty-reply");
  }
  const result=await complete(conn,message,{},async()=>response({choices:[{message:{content:[{type:"reasoning",text:"private"},{type:"text",text:"final"}]}}]}));
  assert.equal(result.text,"final");
  await assert.rejects(complete(conn,message,{},async()=>response({choices:[{finish_reason:"content_filter",message:{content:""}}]})),e=>e.category==="policy");
});
