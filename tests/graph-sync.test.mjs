import test from "node:test";
import assert from "node:assert/strict";
import { createGraphSync, GRAPH_SYNC_INTERVAL as MINUTE } from "../src/lib/ui/graph-sync.ts";
test("refreshes once a minute while visible, pauses in background, resumes when stale", async () => {
 let time = 0, calls = 0, visible = true;
 const sync = createGraphSync({now:()=>time,visible:()=>visible,load:async()=>{calls++;return 200;}});
 await sync.refresh(); await sync.refresh(); assert.equal(calls,1);
 time=MINUTE; await sync.refresh(); assert.equal(calls,2);
 visible=false; time=MINUTE*5; await sync.refresh(); assert.equal(calls,2);
 visible=true; await sync.refresh(); assert.equal(calls,3);
 sync.stop(); await sync.refresh(true); assert.equal(calls,3);
});
test("manual retry bypasses cooldown but overlapping refreshes are deduplicated", async () => {
 let resolve, calls=0;
 const sync=createGraphSync({visible:()=>true,load:()=>{calls++;return new Promise(r=>{resolve=r;});}});
 const first=sync.refresh(); await sync.refresh(true); assert.equal(calls,1);
 resolve(200); await first;
 const next=sync.refresh(true); assert.equal(calls,2); resolve(200); await next;
});
test("errors back off, authentication failures pause until manual retry, success resets cadence",async()=>{
 let time=0,calls=0,status=502;
 const sync=createGraphSync({now:()=>time,visible:()=>true,load:async()=>{calls++;return status;}});
 await sync.refresh(); time=MINUTE;await sync.refresh();assert.equal(calls,1);
 time=2*MINUTE;status=401;await sync.refresh();assert.equal(calls,2);
 time=100*MINUTE;await sync.refresh();assert.equal(calls,2);
 status=200;await sync.refresh(true);assert.equal(calls,3);
 time+=MINUTE;await sync.refresh();assert.equal(calls,4);
});
