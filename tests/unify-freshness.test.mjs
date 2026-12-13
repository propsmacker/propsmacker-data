import test from "node:test";
import assert from "node:assert/strict";
import {assessFreshness as check} from "../scripts/unify-freshness.mjs";
const now=Date.parse("2026-12-06T20:00:00Z"),iso=t=>new Date(t).toISOString(),feed={bookmaker:"hardrockbet",updated:iso(now-2*36e5),games:[{start:iso(now+36e5),props:[{}]}]},usage={month:"2026-12",calls:46};
test("near-game recovery uses budget reserve and avoids stale but distant pulls",()=>{
 const p=check(feed,usage,now);assert.equal(p.pregame,true);assert.equal(p.recover,true);assert.equal(p.reserve,183);
 assert.equal(check({...feed,games:[{start:iso(now+5*36e5),props:[{}]}]},usage,now).recover,false);
 assert.equal(check(feed,{...usage,calls:55},now).recover,false);
 assert.equal(check(feed,null,now).recover,false);
 assert.equal(check(feed,{...usage,calls:240},now).recover,false);
});
test("fresh, completed, invalid and outage feeds are distinguished",()=>{
 assert.equal(check({...feed,updated:iso(now-1000)},usage,now).reason,null);
 assert.equal(check({...feed,games:[{...feed.games[0],live:true}]},usage,now).pregame,false);
 assert.equal(check({...feed,updated:iso(now-10*36e5)},usage,now).reason,"outage");
 assert.equal(check({...feed,bookmaker:"other"},usage,now).invalid,true);
 assert.equal(check({...feed,updated:iso(now+1000)},usage,now).invalid,true);
 assert.equal(check({...feed,games:[{start:iso(now+36e5),props:[]}]},usage,now).invalid,true);
});
test("schedule slots match the lines workflow and stop counting runs already past",async()=>{
 const fs=await import("node:fs"),{PULL_SLOTS,remainingSlots}=await import("../scripts/unify-freshness.mjs");
 const y=fs.readFileSync(".github/workflows/pull-lines.yml","utf8"),cr=[...y.matchAll(/cron: "(\d+) (\d+) \* \* \*"/g)].map(m=>[+m[2],+m[1]]);
 assert.deepEqual([...cr].sort(),[...PULL_SLOTS].sort());
 assert.equal(remainingSlots(Date.parse("2026-12-13T17:37:00Z")),3);assert.equal(remainingSlots(Date.parse("2026-12-13T03:00:00Z")),5);
 const p=check({...feed,updated:"2026-12-13T11:10:00Z",games:[{start:"2026-12-13T18:00:00Z",props:[{}]}]},{month:"2026-12",calls:100},Date.parse("2026-12-13T16:20:00Z"));
 assert.equal(p.pregame,true);assert.equal(p.recover,true);
});
