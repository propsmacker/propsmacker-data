import test from "node:test";
import assert from "node:assert/strict";
import {assess} from "../scripts/sentinel-health.mjs";
const now=Date.parse("2026-12-04T12:00:00Z"),updated=new Date(now).toISOString();
const fixture=()=>Object.fromEntries(["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning","evolution-redistribution","evolution-environment","evolution-games"].map(n=>[n,{updated}]));
test("missing, stale and failed modules produce errors",()=>{const a=fixture();delete a.evolution;assert.equal(assess(a,now).status,"error");assert.equal(assess(fixture(),now+3*36e5).status,"error");assert.equal(assess(fixture(),now,{"evolution-learning":"failure"}).status,"error")});
test("healthy reports and learning warmup are not outages",()=>{const a=fixture();a["evolution-role"].all={n:0};a["evolution-injury"].coverage={logged:12,firstCaptured:0};assert.equal(assess(a,now).status,"ok");assert.equal(assess(a,now).checks.find(c=>c.name==="role_validation").status,"collecting")});
test("missing stats warnings surfaced",()=>{const a=fixture();a["sentinel-grading"].counts={missingStats:2};assert.equal(assess(a,now).status,"warning")});

test("near-game stale Hard Rock pull is flagged without making a request",()=>{const feeds={lines:{bookmaker:"hardrockbet",updated:new Date(now-2*36e5).toISOString(),games:[{league:"NBA",start:new Date(now+36e5).toISOString()}]},players:{nba:{generatedAt:updated}},usage:{month:"2026-12",calls:31}};const h=assess(fixture(),now,{},feeds);assert.equal(h.checks.find(c=>c.name==="hard_rock_freshness").status,"warning");assert.equal(h.status,"warning")});

test("game capture OK does not hide unmatched teams or missing history",()=>{
 const a=fixture();
 a["evolution-games"].snapshotHealth={updated,leagues:{
  nba:{status:"ok",returned:2,diagnostics:{fixtures:8,unmatchedTeams:7,missingMarkets:0,insufficientHistory:0,simulated:1}},
  nhl:{status:"ok",diagnostics:{fixtures:8,unmatchedTeams:6,missingMarkets:0,insufficientHistory:0,simulated:2}},
  nfl:{status:"ok",diagnostics:{fixtures:13,unmatchedTeams:0,missingMarkets:0,insufficientHistory:0,simulated:13}},
  mlb:{status:"not_ready",diagnostics:{}}
 }};
 const r=assess(a,now);assert.equal(r.status,"warning");
 assert.match(r.checks.find(c=>c.name==="game_coverage_nba").detail,/unmatchedTeams=7/);
 assert.match(r.checks.find(c=>c.name==="game_coverage_nhl").detail,/unmatchedTeams=6/);
 assert.ok(!r.checks.some(c=>c.name==="game_coverage_nfl"||c.name==="game_coverage_mlb"));
});
test("missing markets, insufficient history and zero simulations are visible",()=>{
 const a=fixture();a["evolution-games"].snapshotHealth={updated,leagues:{nba:{status:"ok",diagnostics:{fixtures:4,unmatchedTeams:1,missingMarkets:1,insufficientHistory:2,simulated:0}}}};
 const r=assess(a,now);assert.equal(r.status,"warning");assert.match(r.checks.find(c=>c.name==="game_coverage_nba").detail,/missingMarkets=1.*insufficientHistory=2/);assert.equal(r.checks.find(c=>c.name==="game_simulation_nba").status,"warning");
});
test("stale game snapshot health is not green even when reports are fresh",()=>{
 const a=fixture();a["evolution-games"].snapshotHealth={updated:new Date(now-7*36e5).toISOString(),leagues:{}};
 assert.equal(assess(a,now).checks.find(c=>c.name==="game_snapshot_freshness").status,"warning");
});
test("legitimate empty slate or complete capture is not a coverage failure",()=>{
 const a=fixture();a["evolution-games"].snapshotHealth={updated,leagues:{nba:{status:"ok",diagnostics:{fixtures:0,simulated:0}},nfl:{status:"ok",diagnostics:{fixtures:4,unmatchedTeams:0,missingMarkets:0,insufficientHistory:0,simulated:4}}}};
 assert.equal(assess(a,now).status,"ok");
});
