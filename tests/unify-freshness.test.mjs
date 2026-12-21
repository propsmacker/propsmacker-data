import test from "node:test";
import assert from "node:assert/strict";
import {assessFreshness as check} from "../scripts/unify-freshness.mjs";
const now=Date.parse("2026-12-06T20:00:00Z"),iso=t=>new Date(t).toISOString(),feed={bookmaker:"hardrockbet",updated:iso(now-2*36e5),games:[{start:iso(now+36e5),props:[{}]}]},usage={month:"2026-12",calls:46};
test("near-game recovery uses budget reserve and avoids stale but distant pulls",()=>{
 const p=check(feed,usage,now);assert.equal(p.pregame,true);assert.equal(p.recover,true);assert.equal(p.reserve,161); // Sun Dec 6: 3 slots left today + 25 days x 6 + 3 later Sunday 3:40 pulls + 5 spare
 assert.equal(check({...feed,games:[{start:iso(now+5*36e5),props:[{}]}]},usage,now).recover,false);
 assert.equal(check(feed,{...usage,calls:76},now).recover,true);assert.equal(check(feed,{...usage,calls:77},now).recover,false);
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
 const days=f=>f.split(",").flatMap(p=>{const [a,b]=p.split("-").map(Number);return b==null?[a]:Array.from({length:b-a+1},(_,i)=>a+i)});
 const y=fs.readFileSync(".github/workflows/pull-lines.yml","utf8"),cr=[...y.matchAll(/cron: "(\d+) (\d+) \* \* (\*|[\d,-]+)"/g)].map(m=>m[3]==="*"?[+m[2],+m[1]]:[+m[2],+m[1],days(m[3])]);
 assert.deepEqual([...cr].map(String).sort(),[...PULL_SLOTS].map(s=>s.length<3||Array.isArray(s[2])?s:[s[0],s[1],[s[2]]]).map(String).sort());
 // weekdays get the 2 p.m. pull, weekends the 11:45 a.m. one: still one per day
 assert.equal(remainingSlots(Date.parse("2026-12-21T17:00:00Z")),3);assert.equal(remainingSlots(Date.parse("2026-12-19T17:00:00Z")),2); // Monday still has its 2 p.m. pull; Saturday's late-morning pull is past
 assert.equal(remainingSlots(Date.parse("2026-12-13T17:37:00Z")),3);assert.equal(remainingSlots(Date.parse("2026-12-13T03:00:00Z")),5);
 const p=check({...feed,updated:"2026-12-13T11:10:00Z",games:[{start:"2026-12-13T18:00:00Z",props:[{}]}]},{month:"2026-12",calls:100},Date.parse("2026-12-13T16:20:00Z"));
 assert.equal(p.pregame,true);assert.equal(p.recover,true);
});
