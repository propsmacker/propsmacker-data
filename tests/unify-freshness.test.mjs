import test from "node:test";
import assert from "node:assert/strict";
import {assessFreshness as check} from "../scripts/unify-freshness.mjs";
const now=Date.parse("2026-12-06T20:00:00Z"),iso=t=>new Date(t).toISOString(),feed={bookmaker:"hardrockbet",updated:iso(now-2*36e5),games:[{start:iso(now+36e5),props:[{}]}]},usage={month:"2026-12",calls:46};
test("near-game recovery uses budget reserve and avoids stale but distant pulls",()=>{
 const p=check(feed,usage,now);assert.equal(p.pregame,true);assert.equal(p.recover,true);assert.equal(p.reserve,132); // Sun Dec 6, 3 p.m. ET: 2 left today + 25 days x 5 + 5 spare
 assert.equal(check({...feed,games:[{start:iso(now+5*36e5),props:[{}]}]},usage,now).recover,false);
 assert.equal(check(feed,{...usage,calls:105},now).recover,true);assert.equal(check(feed,{...usage,calls:106},now).recover,false);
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
test("the reserve shrinks through the day and month",async()=>{
 const {scheduledReserve:r}=await import("../scripts/unify-freshness.mjs");
 assert.equal(r(Date.parse("2026-12-30T10:00:00Z")),10);assert.equal(r(Date.parse("2026-12-31T10:00:00Z")),5);assert.equal(r(Date.parse("2026-12-31T23:00:00Z")),2);
});
