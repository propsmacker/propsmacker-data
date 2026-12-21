import test from "node:test";
import assert from "node:assert/strict";
import {assess,slateAlignment} from "../scripts/sentinel-health.mjs";
const now=Date.parse("2026-12-04T12:00:00Z"),updated=new Date(now).toISOString();
const fixture=()=>Object.fromEntries(["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning","evolution-redistribution","evolution-environment","evolution-games","evolution-weather"].map(n=>[n,n==="evolution-weather"?{updated,latestSnapshot:{updated,events:0,classes:{}},all:{n:0}}:{updated}]));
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

test("future Eastern slate is distinct from a missing active slate",()=>{
 const at=Date.parse("2026-12-06T03:20:00Z"),g={home:"Houston Rockets",away:"Phoenix Suns",start:"2026-12-06T20:30:00Z"},dataset={generatedAt:"2026-12-06T02:00:00Z",teams:[]};
 assert.equal(slateAlignment([g],dataset,"nba",at).notYetInWindow,1);
 assert.equal(slateAlignment([g],dataset,"nba",Date.parse("2026-12-06T06:00:00Z")).missingInWindow,1);
 assert.equal(slateAlignment([g],dataset,"nfl",at).missingInWindow,1);
});
test("slate matching requires unique exact home and away, common event and kickoff",()=>{
 const g={home:"Houston Rockets",away:"Phoenix Suns",start:"2026-12-04T20:30:00Z"},h={name:g.home,ha:"home",eid:"1",time:g.start},a={name:g.away,ha:"away",eid:"1",time:g.start};
 const d={generatedAt:updated,teams:[h,a]};
 assert.equal(slateAlignment([g],d,"nba",now).matched,1);
 for(const teams of [[h,{...a,eid:"2"}],[h,{...a,live:true}],[h,h,a],[h,{...a,time:"2026-12-04T21:30:00Z"}]])assert.equal(slateAlignment([g],{...d,teams},"nba",now).missingInWindow,1);
});
test("fresh data with missing same-day fixture raises warning",()=>{
 const feeds={lines:{bookmaker:"hardrockbet",updated,games:[{league:"NBA",home:"A",away:"B",start:new Date(now+36e5).toISOString()}]},players:{nba:{generatedAt:updated,teams:[]}}};
 const h=assess(fixture(),now,{},feeds);assert.equal(h.checks.find(c=>c.name==="slate_alignment_nba").status,"warning");
});

test("weather gaps and stale captures are visible",()=>{const a=fixture();a["evolution-weather"].latestSnapshot={updated,events:3,classes:{rain_forecast:1,unknown:2}};assert.equal(assess(a,now).checks.find(c=>c.name==="weather_capture_coverage").status,"warning");a["evolution-weather"].latestSnapshot.updated=new Date(now-7*36e5).toISOString();assert.equal(assess(a,now).checks.find(c=>c.name==="weather_capture_freshness").status,"warning")});

import {marketWatchdog} from "../scripts/watchdog-market.mjs";
const marketCohort=(wins,losses,status)=>({n:wins+losses,wins,losses,hitRate:wins+losses?wins/(wins+losses):null,status});
test("Watchdog catches flagged market and still-promoted upcoming candidates, not other sports",()=>{
 const weak=marketCohort(1,8,"restriction_review"),empty=marketCohort(0,0,"collecting_data");
 const report={version:1,mode:"shadow_only",asOf:updated,byMarket:{"nfl:rushingYards":{strong:weak,good:empty,recommended:weak}}};
 const candidates=[{lg:"nfl",eid:"9",pid:"1",dir:"over",k:"rushingYards",time:new Date(now+3600000).toISOString(),last:{at:updated,ai:85,rating:"Strong",price:-110,top:true}},{lg:"nba",eid:"9",pid:"1",dir:"over",k:"rushingYards",time:new Date(now+3600000).toISOString(),last:{at:updated,ai:85,rating:"Strong",price:-110,top:true}}];
 const c=marketWatchdog(report,now,candidates);assert.match(c.find(x=>x.name==="watchdog_market_nfl:rushingYards_strong").detail,/1–8/);assert.match(c.find(x=>x.name==="watchdog_confidence_conflict_nfl:rushingYards").detail,/^1 recent/);
 candidates[0].last.ai=60;candidates[0].last.top=false;assert.ok(!marketWatchdog(report,now,candidates).some(x=>x.name.includes("confidence_conflict")));
});
test("missing or stale reliability report is not green",()=>{
 assert.equal(marketWatchdog(null,now)[0].status,"warning");
 assert.equal(marketWatchdog({version:1,mode:"shadow_only",asOf:new Date(now-19*36e5).toISOString(),byMarket:{}},now)[0].status,"warning");
 const r=assess(fixture(),now,{}, {watchdogEnabled:true});assert.equal(r.checks.find(c=>c.name==="watchdog_market_feed").status,"warning");
});

 test("Watchdog does not apply Good-tier evidence to Strong snapshots or vice versa",()=>{
 const weak=marketCohort(7,13,"restriction_review"),empty=marketCohort(0,0,"collecting_data");
 const report={version:1,mode:"shadow_only",asOf:updated,byMarket:{"nba:totalRebounds":{strong:empty,good:weak,recommended:empty}}};
 const candidate=ai=>({lg:"nba",eid:"9",pid:String(ai),dir:"under",k:"totalRebounds",time:new Date(now+3600000).toISOString(),last:{at:updated,ai,rating:ai>=80?"Strong":ai>=65?"Good":"Lean",price:-110,top:true}});
 const result=marketWatchdog(report,now,[candidate(85),candidate(70),candidate(60)]);
 assert.match(result.find(x=>x.name==="watchdog_confidence_conflict_nba:totalRebounds").detail,/^1 recent.*historical observations only/);
 assert.ok(!marketWatchdog(report,now,[candidate(85)]).some(x=>x.name.includes("confidence_conflict")));
 report.byMarket["nba:totalRebounds"]={strong:weak,good:empty,recommended:empty};
 assert.ok(!marketWatchdog(report,now,[candidate(70)]).some(x=>x.name.includes("confidence_conflict")));
 report.byMarket["nba:totalRebounds"].recommended=weak;
 assert.match(marketWatchdog(report,now,[candidate(70),candidate(85)]).find(x=>x.name.includes("confidence_conflict")).detail,/^2 recent/);
 });


test("game coverage distinguishes future fixtures only with matching captured sources",()=>{
 const a=fixture(),g={league:"NBA",home:"A",away:"B",start:"2026-12-04T20:30:00Z"},future={league:"NBA",home:"C",away:"D",start:"2026-12-05T20:30:00Z"};
 const teams=[{name:"A",ha:"home",eid:"1",time:g.start},{name:"B",ha:"away",eid:"1",time:g.start}];
 const feeds={lines:{bookmaker:"hardrockbet",updated,games:[g,future]},players:{nba:{generatedAt:updated,teams}}};
 const d={fixtures:2,unmatchedTeams:1,missingMarkets:0,insufficientHistory:0,simulated:1,filtered:0};
 a["evolution-games"].snapshotHealth={updated,sourceReads:{"lines.json":{at:updated},"player-data/nba.json":{at:updated}},leagues:{nba:{status:"ok",rejected:0,diagnostics:d}}};
 const check=(f=feeds,t=now)=>assess(a,t,{},f).checks.find(c=>c.name==="game_coverage_nba");
 assert.equal(check().status,"collecting");assert.match(check().detail,/1 future fixtures/);
 assert.equal(check({...feeds,players:{nba:{generatedAt:updated,teams:[]}}}).status,"warning");
 assert.equal(check({...feeds,lines:{...feeds.lines,updated:new Date(now-1000).toISOString()}}).status,"warning");
 assert.equal(check({...feeds,lines:{...feeds.lines,games:[g,{...future,start:"2026-12-04T21:30:00Z"}]}}).status,"warning");
 d.filtered=1;assert.equal(check().status,"warning");d.filtered=0;
 d.missingMarkets=1;assert.equal(check().status,"warning");d.missingMarkets=0;
 assert.equal(check(feeds,Date.parse("2026-12-05T06:00:00Z")).status,"warning");
});


test("pending and aged grading records cannot disappear from health reporting",()=>{
 const a=fixture();a["sentinel-grading"]={updated,unresolved:[{featured:true},{featured:false}],outsideRecheckWindow:[{featured:true}]};
 const r=assess(a,now);assert.equal(r.status,"warning");assert.match(r.checks.find(c=>c.name==="grading_pending_evidence").detail,/2 unresolved grades; 1 originally featured/);assert.match(r.checks.find(c=>c.name==="grading_older_backlog").detail,/1 unsettled records/);
});

import {nflFixtureIntegrity} from "../scripts/sentinel-health.mjs";
test("WATCHDOG catches Seattle players bound to later fixture even when slate team rows match",()=>{
 const at=Date.parse("2026-12-07T21:00Z"),stamp=new Date(at-60000).toISOString(),sea={id:"26",ab:"SEA",eid:"401873108",time:"2026-12-08T01:15Z",ha:"away",name:"Seattle Seahawks"},dal={id:"6",ab:"DAL",eid:sea.eid,time:sea.time,ha:"home",name:"Dallas Cowboys"},future={...sea,eid:"401873121",time:"2026-12-13T21:25Z"};
 const d={generatedAt:stamp,teams:[sea,dal,future],TP:[{id:"1",t:future},{id:"2",t:dal}]};
 const fixtures=[{league:"nfl",home:dal.name,away:sea.name,start:sea.time}];
 assert.equal(slateAlignment(fixtures,d,"nfl",at).matched,1);
 assert.deepEqual(nflFixtureIntegrity(d,at).misassigned,[{team:"SEA",event:sea.eid,kickoff:sea.time,laterEvents:[future.eid],playerRows:1}]);
 const feeds={lines:{bookmaker:"hardrockbet",updated:stamp,games:fixtures},players:{nfl:d}};
 assert.equal(assess(fixture(),at,{},feeds).checks.find(c=>c.name==="nfl_player_fixture_integrity").status,"warning");
 d.TP[0].t=sea;assert.equal(nflFixtureIntegrity(d,at).misassigned.length,0);
 assert.equal(assess(fixture(),at,{},feeds).checks.find(c=>c.name==="nfl_player_fixture_integrity").status,"ok");
 d.TP.shift();assert.equal(nflFixtureIntegrity(d,at).missing.length,1);assert.equal(nflFixtureIntegrity(d,at).misassigned.length,0);
 assert.equal(nflFixtureIntegrity(d,at+7*36e5),null);
});

test("Project 65 research report failure and underperformance are visible without blocking grading",()=>{
 const a=fixture(),out={"project-65":"success"};
 let h=assess(a,now,out);assert.equal(h.status,"warning");assert.equal(h.checks.find(c=>c.name==="project65_report").status,"warning");
 a["project-65"]={updated,mode:"shadow_only",unifiedIntelligence:{mode:"shadow_only",byLeague:{nba:{n:0},nfl:{n:0}}}};
 h=assess(a,now,out);assert.equal(h.checks.find(c=>c.name==="project65_report").status,"collecting");
 a["project-65"].unifiedIntelligence.byLeague.nba={n:220,eventWeightedImprovement:-.01};
 h=assess(a,now,out);assert.equal(h.checks.find(c=>c.name==="project65_nba").status,"warning");
 h=assess(a,now,{"project-65":"failure"});assert.equal(h.checks.find(c=>c.name==="project65_report").status,"warning");
});

test("market alerts require a unique, in-band, featured observation in the exact capture and tier",()=>{
 const weak=marketCohort(1,8,"restriction_review"),empty=marketCohort(0,0,"collecting_data");
 const report={version:1,mode:"shadow_only",asOf:updated,byMarket:{"nba:points":{strong:weak,good:empty,recommended:empty}}};
 const p={lg:"nba",eid:"9",pid:"1",k:"points",dir:"under",time:new Date(now+3600000).toISOString(),
  first:{top:false,researchOnly:true,at:new Date(now-36e5).toISOString()},last:{at:updated,rating:"Strong",top:true,price:-110,ai:85}};
 const issues=(changes,stamp=updated)=>{
  const row={...p,last:{...p.last,...changes}};
  return marketWatchdog(report,now,[row,row],stamp).filter(x=>x.name.includes("confidence_conflict"));
 };
 assert.match(issues({})[0].detail,/^1 recent Top Pick/);
 for(const changes of [{top:false},{researchOnly:true},{teammateGuard:{pull:true}},{price:-131},{price:131},{price:null},{rating:"Good"},{rating:null}]){
  assert.deepEqual(issues(changes),[]);
 }
 assert.deepEqual(issues({},new Date(now-2*36e5).toISOString()),[]);
});
