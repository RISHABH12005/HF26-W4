import test from "node:test";
import assert from "node:assert/strict";
import {contributionWeeks,monthlyTotals,extractAchievements} from "../src/lib/ui/github-graph.ts";
const days=[{date:"2025-12-31",contributionCount:99},{date:"2026-01-01",contributionCount:3},{date:"2026-12-31",contributionCount:4}];
test("calendar aligns weekdays, excludes adjacent years and leaves unavailable days blank",()=>{
 const weeks=contributionWeeks(days,2026);
 assert.equal(weeks[0][4].date,"2026-01-01");assert.equal(weeks[0][3],null);
 assert.equal(weeks.flat().filter(Boolean).length,2);
 assert.equal(monthlyTotals(days,2026)[0],3);assert.equal(monthlyTotals(days,2026)[11],4);
});
test("only GitHub achievement image URLs are accepted and tier is preserved",()=>{
 const results=extractAchievements('<img src="https://github.githubassets.com/images/modules/profile/achievements/pull-shark-default.png" alt="Achievement: Pull Shark x2"><img src="https://evil.example/githubassets.com/images/modules/profile/achievements/fake.png" alt="Fake">');
 assert.deepEqual(results,[{name:"Pull Shark",imageUrl:"https://github.githubassets.com/images/modules/profile/achievements/pull-shark-default.png",tier:"x2"}]);
});
test("GitHub avatars are allowed, unrelated hosts and unsafe protocols rejected",async()=>{
 const {githubImageUrl}=await import("../src/lib/ui/github-graph.ts");
 assert.equal(githubImageUrl("https://avatars.githubusercontent.com/u/123?v=4","avatar"),"https://avatars.githubusercontent.com/u/123?v=4");
 assert.equal(githubImageUrl("https://avatars1.githubusercontent.com/u/123","avatar"),"https://avatars1.githubusercontent.com/u/123");
 assert.equal(githubImageUrl("https://avatars.githubusercontent.com.evil.example/u/123","avatar"),null);
 assert.equal(githubImageUrl("http://avatars.githubusercontent.com/u/123","avatar"),null);
 assert.equal(githubImageUrl("https://github.githubassets.com/images/modules/profile/achievements/fake.png","avatar"),null);
});
test("profile counts preserve actual zero and do not invent missing numbers",async()=>{
 const {profileCount}=await import("../src/lib/ui/github-graph.ts");
 assert.equal(profileCount(0),0);assert.equal(profileCount(47),47);
 for(const value of [null,undefined,-1,"20",1.5])assert.equal(profileCount(value),null);
});
test("achievement images support lazy loading and retain official tier",()=>{
 const badges=extractAchievements('<img src="/placeholder.png" data-src="https://github.githubassets.com/images/modules/profile/achievements/pull-shark-bronze.png" alt="Achievement: Pull Shark"><img src="https://github.githubassets.com/images/modules/profile/achievements/pull-shark-default.png" alt="Achievement: Pull Shark">');
 assert.equal(badges.length,1);assert.equal(badges[0].tier,"bronze");
 assert.match(badges[0].imageUrl,/bronze/);
});

test("accepts official nested achievement badge paths, rejects external assets",()=>{
 const badges=extractAchievements('<img src="https://github.githubassets.com/images/modules/profile/achievements/pull-shark/pull-shark-bronze.png" alt="Achievement: Pull Shark"><img src="https://github.githubassets.com/images/modules/profile/achievements/yolo/yolo-default.png" alt="Achievement: YOLO"><img src="https://evil.example/images/modules/profile/achievements/yolo/yolo-default.png" alt="Fake">');
 assert.equal(badges.length,2);assert.equal(badges[0].tier,"bronze");assert.equal(badges[1].name,"YOLO");
});

test("profile snapshot is account-scoped and preserves the visible achievement tier",async()=>{const {profileAchievementSnapshot}=await import("../src/lib/ui/github-graph.ts");assert.equal(profileAchievementSnapshot("someone-else"),null);const badges=profileAchievementSnapshot("RISHABH12005");assert.deepEqual(badges.map(b=>b.name),["YOLO","Pull Shark","Quickdraw"]);assert.equal(badges[1].tier,"x2");});
