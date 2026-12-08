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
