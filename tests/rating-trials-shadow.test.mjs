// Quiet tracking: toned-down sims and the traded-player fix (Dec 26, 2026).
import test from "node:test";
import assert from "node:assert/strict";
import {toned,tonedRecord,newTeamGames,tradeFlag,tradeRecord} from "../scripts/rating-trials-shadow.mjs";

const pick=(first={},top={})=>({lg:"nba",pid:"1",n:"A",team:"NO",dir:"under",k:"points",time:"2026-12-26T23:00:00Z",features:{hit:6,sampleSize:10,trendValues:[]},first:{at:"2026-12-26T18:00:00Z",line:20.5,price:-110,overOdds:-110,underOdds:-110,ai:80,rating:"Strong",prob:.6,edge:.1,...first},...top});
const res=r=>({r,v:15,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,status:"STATUS_FINAL",participation:"boxscore_active",verifiedAt:"2026-12-27T10:00:00Z"}});

test("a smaller trust can only keep or lower a rating",()=>{
  assert.equal(toned(pick()),"Strong");
  assert.equal(toned(pick({prob:.5596,edge:.0393,price:-125})),"Lean"); // 54.8% no longer beats -125
  assert.equal(toned(pick({prob:.555,edge:.045,price:-110})),"Good");
  assert.equal(toned(pick({prob:.525,edge:.025,ai:70,rating:"Good"})),"Lean"); // edge falls under 2 points
  assert.equal(toned(pick({ai:70,rating:"Good"})),"Good"); // never raised
  assert.equal(toned(pick({ai:50,rating:"Lean"})),"Lean");
});
test("one pick per player per day, now vs trial",()=>{
  const r=tonedRecord([["d",pick(),res("W")],["d",pick({ai:70,rating:"Good",prob:.525,edge:.025}),res("L")],["d",pick({ai:70,rating:"Good",prob:.525,edge:.025},{pid:"2"}),res("L")]]);
  assert.deepEqual([r.strongGoodNow.won,r.strongGoodNow.lost,r.strongGoodTrial.won,r.strongGoodTrial.lost],[1,1,1,0]);
});
const day=n=>new Date(Date.parse("2026-12-24T00:00Z")-n*2*864e5).toISOString();
const games=(a,b)=>Array.from({length:a+b},(_,i)=>({eid:(i<a?"n":"o")+i,d:day(i),n:{minutes:30,points:i<a?15:30}}));
const hist=(n,to=30)=>({3:{games:[...Array.from({length:n},(_,i)=>({eid:"n"+i,d:day(i)})),{eid:"x",d:day(to)}]}});
const start=Date.parse("2026-12-26T23:00:00Z");
test("only a real trade with 4+ new-team games counts",()=>{
  const pl=(a,b)=>({id:"1",t:{id:"3"},g:games(a,b)});
  assert.equal(newTeamGames(pl(7,10),hist(7),start).games.length,7);
  assert.equal(newTeamGames(pl(3,10),hist(3),start),null); // too few with the new team
  assert.equal(newTeamGames(pl(12,0),hist(12),start),null); // never moved
  assert.equal(newTeamGames({id:"1",t:{id:"3"},g:[{eid:"late",d:day(-.5),n:{}},...games(9,0)]},hist(9),start),null); // latest final not posted yet
  assert.equal(newTeamGames(pl(7,10),hist(7,8),start),null); // his team's list doesn't reach back far enough to tell
});
test("games he played against his new team still count as old-team games",()=>{
  const g=games(7,10);g[8]={...g[8],eid:"h2h",o:"NO"};
  const h=hist(7);h[3].games.push({eid:"h2h",d:g[8].d,o:"BKN"});
  assert.equal(newTeamGames({id:"1",t:{id:"3"},g},h,start).games.length,7);
});
test("the trade fix can switch sides and is graded at that side's price",()=>{
  const engine={simulate:({games})=>({m:games.reduce((s,g)=>s+g.v,0)/games.length}),count:(s,l)=>s.m>l?{over:7,under:3}:{over:3,under:7},gradeSide:({sim,line,side})=>({edge:(sim.m>line)===(side==="over")?.1:-.1})};
  const p=pick({underOdds:120,price:-110},{dir:"over"}),f=tradeFlag(p,{id:"1",t:{id:"3"},g:games(7,12)},hist(7),engine);
  assert.deepEqual([f.side,f.newSide,f.newTeamGames],["over","under",7]);
  const r=tradeRecord([["d",p,res("L"),"k"]],{k:f});
  assert.deepEqual([r.asPosted.lost,r.withFix.won,r.withFix.units,r.sideChanged],[1,1,1.2,1]);
});
