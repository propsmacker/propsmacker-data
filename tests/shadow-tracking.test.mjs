// Quiet tracking: Best Bet flags and the Pinnacle check (Dec 21, 2026).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {randomBytes} from "node:crypto";
import {fitLogit,pOver,bestBet,pinnacleCheck,run,TYPE} from "../scripts/shadow-tracking.mjs";
import {seal} from "../scripts/pinnacle-ledger.mjs";

test("the market model recovers a known under lean and spread effect",()=>{
  let s=7;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
  const X=[],y=[];
  for(let i=0;i<6000;i++){const fo=.3+.4*rnd(),sp=12*rnd(),x=[1,Math.log(fo/(1-fo)),sp/10],z=-.3+1.2*x[1]-.4*x[2];X.push(x);y.push(rnd()<1/(1+Math.exp(-z))?1:0)}
  const w=fitLogit(X,y);
  assert.ok(Math.abs(w[0]+.3)<.12&&Math.abs(w[1]-1.2)<.2&&Math.abs(w[2]+.4)<.15,`got ${w}`);
});
const row=(o)=>({key:o.key,day:o.day,time:o.day+"T23:00:00Z",k:"points",side:o.side||"over",hrName:"Doe, John",line:20.5,price:-110,overOdds:-110,underOdds:-110,
  fairO:.5,spread:o.spread??0,rating:o.rating||"Strong",result:o.result??null,overHit:o.overHit??null});
test("Best Bet flags use only earlier days, are frozen once written, and are graded",()=>{
  const hist=[];for(let i=0;i<600;i++)hist.push(row({key:"h"+i,day:"2026-12-20",overHit:i%5<2,result:"W",rating:"Lean"}));// unders hit 60% earlier
  const tonight=[row({key:"a",day:"2026-12-21",side:"under",result:"W"}),row({key:"b",day:"2026-12-21",side:"over",result:"L"}),row({key:"c",day:"2026-12-21",side:"under",rating:"Good",result:"W"})];
  const after=Date.parse("2026-12-22T10:00:00Z"),r=bestBet([...hist,...tonight],{},"2026-12-21",after);
  assert.equal(r.flags.a.bestBet,true);assert.equal(r.flags.b.bestBet,false);assert.equal(r.flags.c.bestBet,false);assert.equal(r.flags.c.agrees,true);
  assert.equal(r.record.bestBet.won,1);assert.equal(r.record.strongDisagree.lost,1);assert.equal(r.record.good.won,1);
  // frozen: a later run with different history never rewrites tonight's flags
  const again=bestBet([...hist.map(h=>({...h,overHit:!h.overHit})),...tonight],{flags:r.flags,models:r.models},"2026-12-21",after);
  assert.deepEqual(again.flags.a,r.flags.a);
  assert.ok(!("h1" in r.flags)); // history before tracking started is never flagged
  const early=bestBet([...hist,...tonight],{},"2026-12-21",Date.parse("2026-12-21T20:00:00Z"));
  assert.equal(Object.keys(early.flags).length,0); // before tip-off nothing is flagged yet
});
test("Pinnacle check matches by market, name, line and start, and counts agreement",()=>{
  const rows=[row({key:"x",day:"2026-12-15",result:"W"}),row({key:"y",day:"2026-12-15",side:"under",result:"L"})];
  const ledger={a:{start:"2026-12-15T23:00:00Z",type:TYPE.points,line:20.5,name:"Doe, John",pinnacle:.56,hardRock:.5}};
  const c=pinnacleCheck(rows,ledger);
  assert.equal(c.matched,2);assert.equal(c.record.psAgree.won,1);assert.equal(c.record.psDisagree.lost,1);
  assert.equal(c.record.valueVsPinnacle.won,1); // .56 x 1.909 - 1 = +6.9% at -110
  assert.equal(pinnacleCheck(rows,{a:{...ledger.a,start:"2026-12-17T23:00:00Z"}}).matched,0); // a different game never matches
});
test("the published Pinnacle report holds totals only, never a price",()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"shadow-")),key=randomBytes(32);
  for(const d of ["picks-log","picks-results","brain"])fs.mkdirSync(path.join(dir,d));
  const day="2026-12-21",k="nba|1|2|points|over";
  fs.writeFileSync(path.join(dir,"picks-log",day+".json"),JSON.stringify({picks:{[k]:{lg:"nba",dir:"over",k:"points",time:day+"T23:00:00Z",hrName:"Doe, John",features:{spread:3},last:{line:20.5,price:-110,overOdds:-110,underOdds:-110,ai:85}}}}));
  fs.writeFileSync(path.join(dir,"picks-results",day+".json"),JSON.stringify({results:{[k]:{r:"W",v:25}}}));
  fs.writeFileSync(path.join(dir,"brain/pinnacle-pregame.enc.json"),JSON.stringify(seal({version:1,rows:{a:{start:day+"T23:00:00Z",type:TYPE.points,line:20.5,name:"Doe, John",pinnacle:.5731,hardRock:.5}}},key)));
  const {pinOut}=run({dir,key,now:"2026-12-22T10:00:00Z"});
  const txt=fs.readFileSync(path.join(dir,"brain/pinnacle-shadow.json"),"utf8");
  assert.equal(pinOut.status,"ok");assert.equal(pinOut.matched,1);assert.ok(!txt.includes("0.5731")&&!txt.includes(".5731"));
});
test("line conversion: identity, direction, size and limits",async()=>{
  const {convertOver}=await import("../scripts/shadow-tracking.mjs");
  assert.equal(convertOver("points",.55,24.5,24.5),.55);
  const up=convertOver("points",.5,24.5,25.5);assert.ok(up>.43&&up<.46,`points ${up}`); // sd 1.5 x sqrt(24.5) = 7.4
  assert.ok(convertOver("points",.5,24.5,23.5)>.54);
  const reb=convertOver("totalRebounds",.5,7.5,8.5);assert.ok(reb>.33&&reb<.42,`rebounds ${reb}`); // Poisson
  assert.equal(convertOver("points",.5,24.5,26.5),null); // more than 1.5 apart: no conversion
});
test("converted matches count, and closing-line value judges the first posted price",async()=>{
  const {pinnacleCheck,TYPE}=await import("../scripts/shadow-tracking.mjs");
  const r={key:"z",day:"2026-12-15",time:"2026-12-15T23:00:00Z",k:"points",side:"over",hrName:"Doe, John",line:25.5,price:-110,firstLine:24.5,firstPrice:-110,
    fairO:.48,spread:0,rating:"Strong",result:"W",overHit:true};
  const ledger={a:{start:"2026-12-15T23:00:00Z",type:TYPE.points,line:24.5,name:"Doe, John",pinnacle:.6}};
  const c=pinnacleCheck([r],ledger,"2026-12-14",{flags:{z:{bestBet:true}},now:Date.parse("2026-12-16T00:00:00Z")});
  assert.equal(c.matched,1);assert.equal(c.matchedConverted,1);assert.equal(c.matchedExact,0);
  assert.equal(c.record.psAgree.won,1); // Pinnacle at 25.5 still above Hard Rock's .48
  // first posted at 24.5 for -110 with Pinnacle's fair .60 there: +14.5% expected
  assert.equal(c.closingLineValue.Strong.picks,1);assert.ok(Math.abs(c.closingLineValue.Strong.avgClvPct-14.5)<.2);assert.equal(c.closingLineValue.bestBet.beatClosePct,100);
  // a game that hasn't started is left alone
  assert.equal(pinnacleCheck([r],ledger,"2026-12-14",{now:Date.parse("2026-12-15T20:00:00Z")}).picks,0);
});
