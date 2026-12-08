import assert from "node:assert/strict";
import {test} from "node:test";
import {normalizeOrganizationMode, resetOrganizationStatuses} from "../src/lib/workspace/organization-state.ts";
test("saved manual and AI modes round trip independently of recommendations",()=>{
  for(const mode of ["manual","ai"]){
    const saved=JSON.parse(JSON.stringify({organizationMode:normalizeOrganizationMode(mode)}));
    assert.equal(normalizeOrganizationMode(saved.organizationMode,true),mode);
  }
  assert.equal(normalizeOrganizationMode(undefined,true),"manual");
  assert.equal(normalizeOrganizationMode("invalid"),"manual");
  assert.equal(normalizeOrganizationMode("ai",false),"manual");
});
test("organization reset changes statuses without changing repository data",()=>{
  const input=[{id:1,archived:false,status:"Completed",name:"first"},{id:2,archived:true,status:"Needs attention",name:"second"}];
  assert.deepEqual(resetOrganizationStatuses(input),[{...input[0],status:"Not assessed"},{...input[1],status:"On hold"}]);
  assert.equal(input[0].status,"Completed");
});
