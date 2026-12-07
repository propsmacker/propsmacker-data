import test from "node:test";
import assert from "node:assert/strict";
import {capture,evaluate} from "../scripts/evolution-role.mjs";
const at="2026-12-04T12:00:00Z",time="2026-12-05T00:00:00Z";
const candidate={lg:"nfl",k:"receptions",dir:"over",line:3.5,prob:.55,model:"sim10k-v2",time,pid:"1",eid:"2",team:"T",features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110}};
const data=(lg,n)=>({league:lg,generatedAt:"2026-12-04T11:00:00Z",TP:[{id:"1",t:{eid:"2",ab:"T",time,outs:[]},g:Array.from({length:10},(_,i)=>({d:new Date(Date.UTC(2026,11,3-i)).toISOString(),n:n(i)}))}]});
const nfl=data("nfl",i=>({receivingTargets:i<3?9:5,receptions:i<3?6:3,receivingYards:i<3?68:35}));
const entry=()=>({pick:{...candidate,evolutionRole:capture(candidate,nfl,at),first:{at,prob:.55,line:3.5}},result:{r:"W",v:5,at:"2026-12-05T04:00:00Z"},day:"2026-12-04"});
test("NFL target and conversion model",()=>{const w=capture(candidate,nfl,at);assert.equal(w.metric,"receiving_targets");assert.equal(w.distribution,"binomial");assert.equal(w.projectedExposure,7.4);assert.ok(w.probability>0&&w.probability<1);assert.equal(capture({...candidate,k:"receivingYards"},nfl,at).distribution,"empirical")});
test("NBA uses actual attempt fields, not made shots",()=>{const c={...candidate,lg:"nba",k:"points",line:20.5};const madeOnly=data("nba",()=>({points:21,"fieldGoalsMade-fieldGoalsAttempted":8}));assert.equal(capture(c,madeOnly,at),null);const full=data("nba",i=>({points:21,fieldGoalsAttempted:15+i,freeThrowsAttempted:4}));assert.equal(capture(c,full,at).metric,"shot_opportunities")});
test("NHL uses shots for goals and ice time for shot volume",()=>{const d=data("nhl",()=>({shotsTotal:4,goals:1,minutes:20}));assert.equal(capture({...candidate,lg:"nhl",k:"goals",line:.5},d,at).distribution,"binomial");assert.equal(capture({...candidate,lg:"nhl",k:"shotsTotal"},d,at).metric,"time_on_ice")});
test("skip stale, future, missing price, unverified market and impossible rates",()=>{assert.equal(capture(candidate,{...nfl,generatedAt:"2026-12-04T13:00:00Z"},at),null);assert.equal(capture(candidate,{...nfl,generatedAt:"2026-12-02T12:00:00Z"},at),null);assert.equal(capture({...candidate,features:{...candidate.features,underOdds:null}},nfl,at),null);assert.equal(capture({...candidate,features:{...candidate.features,bookLineMatches:false}},nfl,at),null);assert.equal(capture(candidate,data("nfl",()=>({receivingTargets:1,receptions:3})),at),null);assert.equal(capture({...candidate,lg:"mlb"},nfl,at),null)});
test("evaluate only paired, prospective forecasts at identical lines",()=>{const e=entry();const a=evaluate([e]);assert.equal(a.all.n,1);assert.equal(a.all.baselineBrier,.2025);assert.equal(a.all.status,"collecting_data");e.pick.evolutionRole.line=4.5;assert.equal(evaluate([e]).all.n,0);const f=entry();f.pick.evolutionRole.capturedAt="2026-12-04T13:00:00Z";assert.equal(evaluate([f]).all.n,0);const g=entry();g.result.r="L";assert.equal(evaluate([g]).all.n,0)});

import {captureNFL,nflDistribution,sportAudit,POLICIES} from "../scripts/sport-engines.mjs";
test("GRIDIRON volume, signed yards and bounded conversion distributions",()=>{
 const rows=Array.from({length:10},(_,i)=>({e:5+i%3,y:2+i%3}));
 assert.ok(nflDistribution(rows,"conversion",3.5,"over").raw>0);
 const over=nflDistribution(rows,"conversion",3.5,"over"),under=nflDistribution(rows,"conversion",3.5,"under");assert.ok(Math.abs(over.raw+under.raw-1)<.000002);
 assert.ok(nflDistribution(rows.map(r=>({...r,y:-3})),"yards",-1.5,"under").mean<0);
 assert.equal(nflDistribution(rows.map(r=>({...r,y:99})),"conversion",3.5,"over"),null);
 assert.equal(nflDistribution(rows.slice(0,5),"conversion",3.5,"over"),null);
});
test("GRIDIRON capture requires matched first price and fresh NFL opportunity data",()=>{
 const c={...candidate,price:-110},w=captureNFL(c,nfl,at);
 assert.equal(w.model,POLICIES.nfl.model);assert.equal(w.metric,"receivingTargets");assert.equal(w.distribution,"conversion");
 assert.equal(captureNFL({...c,price:150},nfl,at),null);
 assert.equal(captureNFL(c,{...nfl,generatedAt:"2026-12-02T00:00:00Z"},at),null);
 assert.equal(captureNFL({...c,lg:"nba"},nfl,at),null);
});
test("sport lanes are independent and only accept verified paired observations",()=>{
 const c={...candidate,price:-110},w=captureNFL(c,nfl,at);
 const e={pick:{...c,fair:.5,gridironShadow:w,first:{at,prob:.55,line:3.5,price:-110,overOdds:-110,underOdds:-110}},day:"2026-12-04",result:{r:"W",v:5,at:"2026-12-05T04:00:00Z",verification:{version:1,source:"ESPN event summary + player gamelog",final:true,participation:"boxscore_active",verifiedAt:"2026-12-05T04:00:00Z"}}};
 const a=sportAudit([e]);assert.equal(a.leagues.nfl.decisions,1);assert.equal(a.leagues.nba.decisions,0);assert.equal(a.leagues.mlb.status,"data_validation_required");assert.equal(a.leagues.nfl.status,"collecting_data");assert.equal(a.promotion,"manual_only");
 assert.equal(sportAudit([e,e]).leagues.nfl.decisions,0);
 e.result.verification.final=false;assert.equal(sportAudit([e]).leagues.nfl.excluded.unverified_final,1);
});


import {gridironCaptureHealth,keyOf,etDate} from "../scripts/snapshot-picks.mjs";
import {selectPairedGames} from "../scripts/nfl-paired-games.mjs";
test("GRIDIRON capture audit distinguishes new opportunities from old identities without backfill",()=>{
 const c={...candidate,price:-110,gridironShadow:{version:1}},b={...c,pid:"3"},d={...c,pid:"4",gridironShadow:null};
 const days={[etDate(c.time)]:{picks:{[keyOf(c)]:{first:{at}}}}};
 const out=gridironCaptureHealth(days,[c,c,b,d],at);
 assert.equal(out.existingCandidates,1);assert.equal(out.existingNowEligible,1);assert.equal(out.newCandidates,2);assert.equal(out.newForecasts,1);assert.equal(out.newUnavailable,1);assert.equal(days[etDate(c.time)].picks[keyOf(c)].gridironShadow,undefined);
});
test("NFL research prioritizes imminent teams without exceeding two teams or four historical games",()=>{
 const now=Date.parse("2026-12-07T17:00Z"),teams=["AAA","BBB","CCC","DDD"],available=[];
 teams.forEach((ab,i)=>{for(let n=1;n<=2;n++)available.push({id:i*2+n,status_state:"final",date:new Date(now-n*7*864e5).toISOString(),home_team:{abbreviation:ab},visitor_team:{abbreviation:"ZZZ"}})});
 const dataset={TP:teams.map((ab,i)=>({t:{ab,time:new Date(now+(i>=2?3:48)*36e5).toISOString(),live:false}}))};
 const chosen=selectPairedGames(available,dataset,now);assert.deepEqual([...chosen.pairedTeams].sort(),["CCC","DDD"]);assert.equal(chosen.games.length,4);
});


import {captureParlays,recordParlays,ticketResult,parlayReport,quality} from "../scripts/parlay-shadow.mjs";
const pa="2026-12-07T16:00:00Z",pt="2026-12-08T01:00:00Z";
const pleg=(id,event,more={})=>({lg:"nba",eid:String(event),pid:String(id),name:"P"+id,k:"points",dir:"over",line:10.5,price:-110,prob:.65,ai:78,sample:10,history:[12,14,13,11,14,8,12,13,10,15],weatherRisk:"none",time:pt,...more});
const p1=pleg(1,11),p2=pleg(2,12),p3=pleg(3,13,{prob:.72}),p4=pleg(4,14,{injured:true});
const psnap={version:1,league:"nba",at:pa,pool:[p1,p2,p3,p4],sets:[{name:"Safest 2-leg",legs:[p1,p2]}]};
test("parlay challenger is prospective, distinct-game, and never forces injury or a flagged cohort",()=>{
 const r=captureParlays(psnap,null,pa);assert.equal(r.tickets.length,1);assert.equal(r.tickets[0].challenger.length,2);assert.ok(r.tickets[0].challenger.some(x=>x.pid==="3"));assert.ok(!r.tickets[0].challenger.some(x=>x.pid==="4"));
 const rel={mode:"shadow_only",asOf:pa,byMarket:{"nba:points":{good:{n:10,events:5,hitRate:.2,status:"restriction_review"}}}};
 assert.equal(captureParlays(psnap,rel,pa).tickets[0].challenger,null);
 assert.equal(quality(p1,{...rel,asOf:"2026-12-08T00:00:00Z"},pa)>0,true);
 const same=pleg(2,11);assert.equal(captureParlays({...psnap,pool:[p1,same],sets:[{name:"Safest 2-leg",legs:[p1,same]}]},null,pa).tickets.length,0);
 const ledger={};assert.equal(recordParlays(ledger,[psnap],null,pa),1);assert.equal(recordParlays(ledger,[{...psnap,pool:[p1,p2],at:pa}],null,pa),0);assert.equal(Object.values(ledger)[0].pool,4);
});
test("parlay grades its captured line, rejects mismatched identity and excludes reduced tickets",()=>{
 const verified=r=>r?.verified===true;
 const lookup=x=>({pick:{...x,line:8.5},result:{r:"W",v:10,at:"2026-12-08T05:00:00Z",verified:true}});
 assert.equal(ticketResult([p1,p2],lookup,verified,pa),"L");
 assert.equal(ticketResult([p1,p2],x=>({...lookup(x),result:{...lookup(x).result,v:12}}),verified,pa),"W");
 assert.equal(ticketResult([p1,p2],x=>({...lookup(x),result:{...lookup(x).result,r:"V"}}),verified,pa),"reduced");
 assert.equal(ticketResult([p1,p2],x=>({...lookup(x),pick:{...x,eid:"99"}}),verified,pa),"pending");
 const ledger={};recordParlays(ledger,[psnap],null,pa);
 const report=parlayReport(ledger,lookup,verified,"2026-12-08T06:00:00Z");
 assert.equal(report.groups["nba:Safest 2-leg"].paired,1);assert.equal(report.groups["nba:Safest 2-leg"].baselineLosses,1);assert.equal(report.promotion,"manual_only");
});


import {selectTeamFixtures} from "../scripts/team-fixture-priority.mjs";
test("NFL Monday night team cannot be overwritten by next Sunday's game",()=>{
 const now=Date.parse("2026-12-07T21:00Z"),tonight={id:"26",eid:"401873108",time:"2026-12-08T01:15Z",live:false},future={id:"26",eid:"401873121",time:"2026-12-13T21:25Z",live:false},other={id:"6",eid:"401873108",time:tonight.time,live:false};
 for(const rows of [[tonight,future,other],[future,tonight,other]])assert.equal(selectTeamFixtures(rows,"nfl",now).find(t=>t.id==="26").eid,tonight.eid);
 assert.equal(selectTeamFixtures([tonight,future,other],"nfl",Date.parse("2026-12-08T05:00Z")).find(t=>t.id==="26").eid,future.eid);
 assert.equal(selectTeamFixtures([tonight,future],"nba",now)[0].eid,future.eid);
 assert.equal(selectTeamFixtures([tonight,future,other],"nfl",now).length,2);
});

import {captureUsage} from "../scripts/usage-intelligence.mjs";
import {mergeSnapshot} from "../scripts/snapshot-picks.mjs";
const usageAt="2026-12-07T20:00:00Z",usageStart="2026-12-08T00:00:00Z";
const usageCandidate={lg:"nba",k:"points",pid:"1",eid:"2",team:"T",time:usageStart,dir:"over",line:20.5,prob:.55,ai:70};
const usageData=(lg,stats)=>({league:lg,generatedAt:"2026-12-07T19:00:00Z",TP:[{id:"1",t:{eid:"2",ab:"T",time:usageStart,live:false},g:Array.from({length:10},(_,i)=>({d:new Date(Date.UTC(2026,11,6-i)).toISOString(),n:stats(i)}))}]});
test("usage proxy uses total opportunities divided by actual minutes, not a team usage percentage",()=>{
 const d=usageData("nba",i=>({fieldGoalsAttempted:i<5?20:10,freeThrowsAttempted:0,turnovers:0,minutes:i<5?40:20}));
 const w=captureUsage(usageCandidate,d,usageAt);
 assert.equal(w.status,"captured");assert.equal(w.last5,.5);assert.equal(w.last10,.5);assert.equal(w.relativeChange,0);assert.equal(w.shareStatus,"not_verified");
 assert.equal(captureUsage({...usageCandidate,k:"assists"},d,usageAt).status,"unsupported_market");
 delete d.TP[0].g[0].n.turnovers;assert.equal(captureUsage(usageCandidate,d,usageAt).status,"invalid_or_missing_inputs");
});
test("NFL target volume is not target share; reject stale and mismatched fixtures",()=>{
 const c={...usageCandidate,lg:"nfl",k:"receptions"},d=usageData("nfl",i=>({receivingTargets:i<5?8:4}));
 const w=captureUsage(c,d,usageAt);assert.equal(w.last5,8);assert.equal(w.prior5,4);assert.equal(w.last10,6);assert.equal(w.relativeChange,1);assert.equal(w.shareStatus,"not_verified");
 assert.equal(captureUsage(c,{...d,generatedAt:"2026-12-07T10:00:00Z"},usageAt).status,"missing_stale_or_future_source");
 assert.equal(captureUsage(c,{...d,generatedAt:"2026-12-07T21:00:00Z"},usageAt).status,"missing_stale_or_future_source");
 d.TP[0].t.live=true;assert.equal(captureUsage(c,d,usageAt).status,"unverified_fixture");
 d.TP[0].t.live=false;d.TP[0].t.eid="99";assert.equal(captureUsage(c,d,usageAt).status,"unverified_fixture");
 d.TP[0].t.eid="2";d.TP[0].g[1].d=d.TP[0].g[0].d;assert.equal(captureUsage(c,d,usageAt).status,"insufficient_or_duplicate_history");
});
test("usage observation preserves first snapshot and live grading fields",()=>{
 const days={},c={...usageCandidate,usageIntelligence:{status:"captured",last5:.5}};
 mergeSnapshot(days,[c],usageAt);
 const rec=Object.values(Object.values(days)[0].picks)[0];
 mergeSnapshot(days,[{...c,usageIntelligence:{status:"captured",last5:.8}}],"2026-12-07T21:00:00Z");
 assert.equal(rec.first.usageIntelligence.last5,.5);assert.equal(rec.last.usageIntelligence.last5,.8);assert.equal(rec.first.prob,.55);assert.equal(rec.last.ai,70);
});
