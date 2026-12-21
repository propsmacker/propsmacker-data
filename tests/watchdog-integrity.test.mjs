import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {ratingProblems,rosterProblems,rosterIndex,resultProblems,audit} from "../scripts/watchdog-integrity.mjs";

const base={lg:"nba",pid:"1",n:"Test Player",eid:"9",team:"BOS",opp:"NY",k:"points",label:"Points",dir:"over",line:20.5,
 rating:"Good",ai:70,fair:.52,simHits:6000,features:{hit:7,sampleSize:10,hasBook:true,bookLineMatches:true,weatherRisk:"none"},first:{ai:70,price:-110,line:20.5}};

test("clean picks pass the rating rules",()=>{
 assert.deepEqual(ratingProblems(base),[]);
 assert.deepEqual(ratingProblems({...base,rating:"Strong",ai:85,first:{...base.first,ai:85}}),[]);
 assert.deepEqual(ratingProblems({...base,rating:"Lean",ai:40,first:{...base.first,ai:40},features:{researchOnly:true}}),[]);
});

test("catches every kind of incorrect rating",()=>{
 const one=p=>ratingProblems(p).join(" | ");
 assert.match(one({...base,first:{...base.first,ai:58}}),/score 58 belongs to a different tier/);
 assert.match(one({...base,features:{...base.features,researchOnly:true}}),/research-held/);
 assert.match(one({...base,features:{...base.features,bookLineMatches:false}}),/matching Hard Rock line/);
 assert.match(one({...base,first:{...base.first,price:150}}),/long shot/);
 assert.match(one({...base,simHits:8000}),/20 pts above/);
 assert.match(one({...base,features:{...base.features,weatherRisk:"high"}}),/high weather risk/);
 const strong={...base,rating:"Strong",ai:85,first:{...base.first,ai:85}};
 assert.match(one({...strong,features:{...base.features,hit:5}}),/only went over in 5 of 10/);
 assert.match(one({...strong,features:{...base.features,injured:true}}),/injured/);
 assert.match(one({...base,rating:"Great"}),/no valid rating/);
});

test("player-team mismatches against current rosters",()=>{
 const idx=rosterIndex({nba:{TP:[{id:"1",n:"Test Player",t:{ab:"BOS",opp:"NY",eid:"9"}},{id:"2",n:"Moved",t:{ab:"MIA",opp:"ATL",eid:"8"}}]}});
 const loaded=new Set(["nba"]);
 assert.deepEqual(rosterProblems(base,idx,loaded),[]);
 assert.match(rosterProblems({...base,pid:"2"},idx,loaded)[0],/current roster data has him on MIA/);
 assert.match(rosterProblems({...base,pid:"3"},idx,loaded)[0],/not on any current roster/);
 assert.match(rosterProblems({...base,opp:"PHI"},idx,loaded)[0],/opponent should be NY/);
 assert.deepEqual(rosterProblems({...base,lg:"nfl",pid:"3"},idx,loaded),[]); // league data not loaded: no guess
});

test("grading discrepancies",()=>{
 const ok={r:"W",v:25,verification:{participation:"boxscore_active"}};
 assert.deepEqual(resultProblems(base,ok),[]);
 assert.match(resultProblems(base,{...ok,r:"L"})[0],/graded L but 25 vs 20.5 is a W/);
 assert.match(resultProblems(base,{r:"W",v:null})[0],/no stat value/);
 assert.match(resultProblems(base,{...ok,verification:{participation:"absent_final"}})[0],/participation/);
 assert.deepEqual(resultProblems(base,{r:"V",v:null}),[]);
});

test("full audit on a small repo copy: stale grading, unsettled backlog, live-only checks",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wd-"));
 const now=Date.parse("2026-12-14T15:00:00Z");
 for(const d of ["picks-log","picks-results","brain","player-data"])fs.mkdirSync(path.join(root,d));
 const w=(f,j)=>fs.writeFileSync(path.join(root,f),JSON.stringify(j));
 const live={...base,time:"2026-12-15T00:00Z",first:{...base.first,ai:58,at:"2026-12-14T10:00:00Z"},last:{at:"2026-12-14T14:00:00Z",ai:58,rating:"Good",line:20.5,price:-110}};
 const dropped={...base,pid:"5",time:"2026-12-15T00:00Z",first:{...base.first,ai:50,at:"2026-12-12T10:00:00Z"},last:{at:"2026-12-12T12:00:00Z"}};
 w("picks-log/2026-12-14.json",{picks:{a:live,b:dropped}});
 w("picks-log/2026-12-13.json",{picks:{c:{...base,time:"2026-12-13T00:00Z"}}});
 w("picks-results/2026-12-13.json",{results:{c:{r:"L",v:30,verification:{participation:"boxscore_active"}}}});
 w("brain/sentinel-grading.json",{updated:"2026-12-12T09:00:00Z",unresolved:[{time:"2026-12-12T00:00Z",reason:"participation_unverified"}],outsideRecheckWindow:[]});
 w("brain/record.json",{updated:"2026-12-14T09:00:00Z",integrity:{invalidGrade:2,missingFirst:5}});
 w("player-data/nba.json",{generatedAt:"2026-12-14T12:00:00Z",TP:[{id:"1",t:{ab:"BOS",opp:"NY",eid:"9"}}]});
 const {problems}=audit(root,now),text=problems.join("\n");
 assert.match(text,/Incorrect ratings on 1 upcoming/); // dropped pick not counted
 assert.match(text,/Stale grading/);
 assert.match(text,/Grading discrepancies in 1/);
 assert.match(text,/Unsettled grades: 1 pick/);
 assert.match(text,/Scorecard integrity errors: 2 invalidGrade/);
 assert.doesNotMatch(text,/missingFirst/);
 assert.doesNotMatch(text,/Player-team/);
});

test("rating order is judged on the current rating policy only",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wd2-"));
 for(const d of ["picks-log","picks-results","brain","player-data"])fs.mkdirSync(path.join(root,d));
 const w=(f,j)=>fs.writeFileSync(path.join(root,f),JSON.stringify(j));
 const now=Date.parse("2026-12-14T15:00:00Z");
 w("picks-log/2026-12-14.json",{picks:{a:{...base,ratingPolicy:"agree-v1",time:"2026-12-15T00:00Z",first:{...base.first,at:"2026-12-14T14:00:00Z"}}}});
 w("brain/sentinel-grading.json",{updated:"2026-12-14T10:00:00Z",unresolved:[],outsideRecheckWindow:[]});
 w("brain/record.json",{updated:"2026-12-14T10:00:00Z",integrity:{}});
 const t=(W,L)=>({W,L,n:W+L,hitRate:W/(W+L)});
 w("brain/stabilization.json",{day:1,status:"collecting",last7:{top:t(10,5)},byPolicy:{
  "before-agree-v1":{strong:t(60,40),good:t(50,50),lean:t(60,40),order:{goodOverLean:"broken"}},
  "agree-v1":{strong:t(70,40),good:t(60,50),lean:t(55,60),order:{strongOverGood:"holds",goodOverLean:"holds",strongOverLean:"holds"}}}});
 let out=audit(root,now);
 assert.doesNotMatch(out.problems.join("\n"),/Rating order broken/);
 assert.match(out.notes.join("\n"),/65% target: Top Picks last 7 days 10-5/);
 w("brain/stabilization.json",{byPolicy:{"agree-v1":{strong:t(40,70),good:t(60,50),lean:t(55,60),order:{strongOverGood:"broken",goodOverLean:"holds",strongOverLean:"broken"}}}});
 out=audit(root,now);
 assert.match(out.problems.join("\n"),/Rating order broken on the current rules \(agree-v1\): Strong over Good, Strong over Lean/);
});

test("NFL picks follow nfl-trend-v1: unders research only, Good needs 60%, no big-gap cap",()=>{
 const nfl={...base,lg:"nfl",k:"receivingYards",label:"Rec Yds",ratingPolicy:"nfl-trend-v1"};
 assert.deepEqual(ratingProblems({...nfl,fair:.5,simHits:7500}),[]); // big gap is allowed in NFL
 assert.match(ratingProblems({...base,fair:.5,simHits:7500}).join(),/20 pts above/); // still flagged elsewhere
 assert.match(ratingProblems({...nfl,dir:"under"}).join(),/NFL unders are research only/);
 assert.match(ratingProblems({...nfl,features:{...nfl.features,hit:5}}).join(),/NFL Good needs 60%/);
 assert.deepEqual(ratingProblems({...nfl,dir:"under",rating:"Lean",ai:60,first:{...nfl.first,ai:60}}),[]);
});

import {latestObservations,atObservation} from "../scripts/watchdog-observations.mjs";
test("teammate holds preserve research scores and still flag a contradictory Top Pick or missing hold",()=>{
 const held={...base,features:{...base.features,researchOnly:true,teammateGuard:{pull:true}},first:{...base.first,top:false}};
 assert.deepEqual(ratingProblems(held),[]);
 assert.match(ratingProblems({...held,first:{...held.first,top:true}}).join(),/both held and Top/);
 assert.match(ratingProblems({...held,features:{...held.features,researchOnly:false}}).join(),/without the research hold/);
 assert.match(ratingProblems({...held,rating:"Lean",first:{ai:55,top:true}}).join(),/both held and Top/);
});
test("only the exact capture is compared. Stale, future and ambiguous copies are excluded",()=>{
 const at="2026-12-14T14:00:00Z",now=Date.parse(at)+6e4;
 const a={...base,time:"2026-12-15T00:00:00Z",last:{at,rating:"Strong",ai:85,price:-120}};
 const b={...a,pid:"2",last:{...a.last,at:"2026-12-14T13:45:00Z"}};
 assert.deepEqual(latestObservations([a,a,b],now,at).candidates,[a]);
 const c=latestObservations([a,{...a,last:{...a.last,ai:40}}],now,at);
 assert.equal(c.ambiguous,1);assert.deepEqual(c.candidates,[]);
 assert.deepEqual(latestObservations([a],now+9*36e5,at).candidates,[]);
 assert.deepEqual(latestObservations([a],now-2*6e4,at).candidates,[]);
 assert.deepEqual(latestObservations([a],now,new Date(now).toISOString()).candidates,[]);
});
test("a stale observation cannot borrow the other snapshot's score, price, policy or hold",()=>{
 const a={...base,features:{researchOnly:true,injured:true},first:{ai:35,price:150,at:"2026-12-14T13:00Z",researchOnly:true},
  last:{at:"2026-12-14T14:00Z",line:19.5,ai:85,price:-120,rating:"Strong",top:true}};
 assert.deepEqual(ratingProblems(atObservation(a)),[]);
 const b={...a,last:{...a.last,price:145,ratingEvidence:{injured:true,hit:4,sampleSize:10}}};
 const reports=ratingProblems(atObservation(b)).join();
 assert.match(reports,/long shot/);assert.match(reports,/injured/);assert.match(reports,/4 of 10/);
});
