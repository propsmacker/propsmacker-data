import test from "node:test";
import assert from "node:assert/strict";
import {benchmarkBudget,compareBooks} from "../scripts/pinnacle-benchmark.mjs";
const now=Date.parse("2026-12-03T15:00:00Z");
const info={42:{prop:true,period:"result",line:15.5,outcomes:{1:"Over",2:"Under"}}};
const fixture=(book,over=2,under=2)=>({fixtureId:"a",tournamentId:1,participant1Id:1,participant2Id:2,statusId:0,startTime:"2026-12-04T00:00:00Z",bookmakerOdds:{[book]:{markets:{42:{outcomes:{1:{players:{9:{playerName:"Player",price:over}}},2:{players:{9:{playerName:"Player",price:under}}}}}}}}});
test("reserve scheduled primary requests and a five-call buffer",()=>{
 // Thu Dec 3 15:00 UTC: 3 Hard Rock pulls left today + 28 days x 6 + 4 Sunday 3:40 pulls + 5 spare = 180.
 assert.equal(benchmarkBudget(59,240,new Date(now)),true);
 assert.equal(benchmarkBudget(60,240,new Date(now)),false);
 assert.equal(benchmarkBudget(239,240,new Date("2026-12-31")),false);
});
test("same fixture, player, market, line and two prices required",()=>{
 const h=fixture("hardrockbet"),p=fixture("pinnacle",1.8,2.2);
 assert.deepEqual(compareBooks([h],[p],info,"hardrockbet",now),{matchedFixtures:1,matchedProps:1,meanAbsoluteProbabilityGap:.05});
 p.bookmakerOdds.pinnacle.markets[42].outcomes[2].players[9].playerName="Different";
 assert.equal(compareBooks([h],[p],info,"hardrockbet",now).matchedProps,0);
 p.statusId=1;
 assert.equal(compareBooks([h],[p],info,"hardrockbet",now).matchedFixtures,0);
});

test("per-prop rows keep both books' no-vig chances for matched props only",async()=>{
 const {matchProps}=await import("../scripts/pinnacle-benchmark.mjs");
 const h=fixture("hardrockbet",1.9,1.9),p=fixture("pinnacle",1.8,2.2);
 const rows=matchProps([h],[p],{42:{...info[42],type:"points"}},"hardrockbet",now);
 assert.equal(rows.length,1);assert.equal(rows[0].name,"Player");assert.equal(rows[0].type,"points");assert.equal(rows[0].line,15.5);
 assert.equal(rows[0].hardRockFairOver,.5);assert.equal(rows[0].pinnacleFairOver,.55);
});
test("ledger is encrypted, keeps the price closest to tip-off and drops old games",async()=>{
 const {seal,unseal,mergeRows,saveRows}=await import("../scripts/pinnacle-ledger.mjs");
 const fs=await import("node:fs"),os=await import("node:os"),path=await import("node:path");
 const key=Buffer.alloc(32,7),row={fixtureId:"a",start:"2026-12-04T00:00:00Z",type:"points",line:15.5,name:"Player",pinnacleFairOver:.55,hardRockFairOver:.5};
 let l=mergeRows(null,[row],"2026-12-03T15:00:00Z");
 l=mergeRows(l,[{...row,pinnacleFairOver:.57}],"2026-12-03T23:30:00Z");
 const r=Object.values(l.rows)[0];assert.equal(r.pinnacle,.57);assert.equal(r.minutesBefore,30);
 assert.equal(Object.keys(mergeRows(l,[{...row,pinnacleFairOver:.6}],"2026-12-04T01:00:00Z").rows).length,1); // started: not overwritten
 assert.equal(Object.values(mergeRows(l,[{...row,pinnacleFairOver:.6}],"2026-12-04T01:00:00Z").rows)[0].pinnacle,.57);
 assert.equal(Object.keys(mergeRows(l,[],"2027-02-01T00:00:00Z").rows).length,0); // 45-day window
 const sealed=seal(l,key);assert.equal(JSON.stringify(sealed).includes("Player"),false);assert.deepEqual(unseal(sealed,key),l);
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"pin-")),"l.json");
 assert.equal(saveRows([row],"2026-12-03T15:00:00Z",{file,key:null}),null);assert.equal(fs.existsSync(file),false);
 assert.deepEqual(saveRows([row],"2026-12-03T15:00:00Z",{file,key}),{saved:1,total:1,games:0});
 assert.equal(fs.readFileSync(file,"utf8").includes("Player"),false);
});

test("Pinnacle-only props are kept even when Hard Rock posts a different line (Dec 21, 2026)",async()=>{
 const {pinnacleProps}=await import("../scripts/pinnacle-benchmark.mjs");
 const p=fixture("pinnacle",1.8,2.2);
 const rows=pinnacleProps([p],{42:{...info[42],type:"playertotals-points"}},now);
 assert.equal(rows.length,1);assert.equal(rows[0].line,15.5);assert.equal(rows[0].pinnacleFairOver,.55);assert.equal("hardRockFairOver" in rows[0],false);
 assert.equal(pinnacleProps([{...p,statusId:1}],{42:info[42]},now).length,0); // started games never saved
});
test("Pinnacle main game lines: closest to even, two-way only, full game only",async()=>{
 const {pinnacleGameLines}=await import("../scripts/pinnacle-benchmark.mjs");
 const mk=(o1,o2)=>({outcomes:{1:{players:{0:{price:o1}}},2:{players:{0:{price:o2}}}}});
 const f={fixtureId:"g",tournamentId:1,participant1Id:1,participant2Id:2,statusId:0,startTime:"2026-12-04T00:00:00Z",
  bookmakerOdds:{pinnacle:{markets:{1:mk(1.91,1.91),2:mk(1.5,2.6),3:mk(1.95,1.87),4:mk(1.9,1.9)}}}};
 const m={1:{name:"Handicap (incl. overtime)",period:"result",line:-11.5,outcomes:{1:"1",2:"2"}},2:{name:"Handicap (incl. overtime)",period:"result",line:-14.5,outcomes:{1:"1",2:"2"}},
  3:{name:"Over Under (incl. overtime)",period:"result",line:224.5,outcomes:{1:"Over",2:"Under"}},4:{name:"Handicap (incl. overtime)",period:"p1",line:-3.5,outcomes:{1:"1",2:"2"}}};
 const g=pinnacleGameLines([f],m,now)[0];
 assert.equal(g.lines.length,2);
 assert.deepEqual(g.lines.find(l=>l[0].startsWith("Handicap")).slice(0,2),["Handicap (incl. overtime)",-11.5]);
 assert.equal(g.lines.find(l=>l[0].startsWith("Over Under"))[1],224.5);
});
test("ledger: a Pinnacle-only row never replaces a matched row from the same pull; game lines are kept",async()=>{
 const {mergeRows}=await import("../scripts/pinnacle-ledger.mjs");
 const row={fixtureId:"a",start:"2026-12-04T00:00:00Z",type:"points",line:15.5,name:"Player",pinnacleFairOver:.55,hardRockFairOver:.5};
 const l=mergeRows(null,[row,{...row,hardRockFairOver:undefined,pinnacleFairOver:.6},{...row,line:16.5,hardRockFairOver:undefined}],"2026-12-03T23:30:00Z",undefined,
  [{fixtureId:"a",start:"2026-12-04T00:00:00Z",p1:1,p2:2,tournamentId:1,lines:[["Handicap (incl. overtime)",-3.5,"1",.5,"2"]]}]);
 const rows=Object.values(l.rows);
 assert.equal(rows.length,2);assert.equal(rows.find(r=>r.line===15.5).hardRock,.5);assert.equal(rows.find(r=>r.line===15.5).pinnacle,.55);
 assert.equal("hardRock" in rows.find(r=>r.line===16.5),false);
 assert.equal(l.games.a.lines[0][1],-3.5);
 assert.equal(Object.keys(mergeRows(l,[],"2027-02-01T00:00:00Z").games).length,0); // 45-day window
});
