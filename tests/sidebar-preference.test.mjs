import assert from "node:assert/strict";
import {test} from "node:test";
import {SIDEBAR_WIDTH,decodeSidebarPreference,encodeSidebarPreference,sidebarPreferenceKey} from "../src/lib/ui/sidebar-preference.ts";

test("sidebar collapse and expand round trip from a single preference",()=>{
  for(const collapsed of [true,false]){
    const saved=encodeSidebarPreference(collapsed);
    assert.equal(decodeSidebarPreference(saved),collapsed);
    assert.equal(JSON.parse(saved).width,collapsed?SIDEBAR_WIDTH.collapsed:SIDEBAR_WIDTH.expanded);
  }
  assert.ok(SIDEBAR_WIDTH.collapsed<SIDEBAR_WIDTH.expanded);
});
test("legacy arbitrary sidebar widths cannot distort layout",()=>{
  assert.equal(decodeSidebarPreference('{"collapsed":true,"width":99999}'),true);
  assert.equal(decodeSidebarPreference('{"collapsed":false,"width":1}'),false);
  for(const value of [null,"invalid","{}",'{"collapsed":"true"}',"null","[]","true"])assert.equal(decodeSidebarPreference(value),false);
});
test("sidebar preferences are isolated by GitHub account and case insensitive",()=>{
  assert.equal(sidebarPreferenceKey("ExampleUser"),sidebarPreferenceKey("exampleuser"));
  assert.notEqual(sidebarPreferenceKey("ExampleUser"),sidebarPreferenceKey("AnotherUser"));
});
