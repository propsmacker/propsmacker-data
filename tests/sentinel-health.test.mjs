import test from "node:test";
import assert from "node:assert/strict";
import {assess} from "../scripts/sentinel-health.mjs";
const now=Date.parse("2026-12-04T12:00:00Z"),updated=new Date(now).toISOString();
const fixture=()=>Object.fromEntries(["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning"].map(n=>[n,{updated}]));
test("missing, stale and failed modules produce errors",()=>{const a=fixture();delete a.evolution;assert.equal(assess(a,now).status,"error");assert.equal(assess(fixture(),now+3*36e5).status,"error");assert.equal(assess(fixture(),now,{"evolution-learning":"failure"}).status,"error")});
test("healthy reports and learning warmup are not outages",()=>{const a=fixture();a["evolution-role"].all={n:0};a["evolution-injury"].coverage={logged:12,firstCaptured:0};assert.equal(assess(a,now).status,"ok");assert.equal(assess(a,now).checks.find(c=>c.name==="role_validation").status,"collecting")});
test("missing stats warnings surfaced",()=>{const a=fixture();a["sentinel-grading"].counts={missingStats:2};assert.equal(assess(a,now).status,"warning")});
