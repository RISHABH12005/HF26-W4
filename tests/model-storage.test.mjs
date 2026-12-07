import assert from "node:assert/strict";
import { test } from "node:test";
import { readModelState } from "../src/lib/ai/model-storage.ts";
const key = "test-secret-api-key";
const model = {id:"nvidia/nemotron-3-ultra-550b-a55b:free",billing:"Free model"};
test("stored verified model survives database reload for both actual and legacy encoded JSONB", () => {
  for(const saved of [[model],JSON.stringify([model])]){
    assert.deepEqual(readModelState(saved,model.id,"openrouter",key), {model:model.id,models:[model]});
  }
});
test("invalid, unverified, or secret-bearing model selections fail closed", () => {
  for(const saved of [null,"invalid JSON",{},JSON.stringify(JSON.stringify([model])),[]]){
    assert.equal(readModelState(saved,model.id,"openrouter",key).model,null);
  }
  assert.equal(readModelState([model],"unverified-model","openrouter",key).model,null);
  assert.deepEqual(readModelState([{id:key,billing:"Free model"}],key,"openrouter",key),{model:null,models:[]});
});
