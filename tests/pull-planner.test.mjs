import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";
import {planDay,dayBudget,decide,etDay,etTime,startsFor,show,waitFor} from "../scripts/pull-planner.mjs";
const H=36e5,M=6e4,et=(d,h,m=0)=>new Date(etTime(d,h,m)).toISOString();
const xmas=[[12,0,"NBA"],[13,0,"NFL"],[14,30,"NBA"],[16,30,"NFL"],[17,0,"NBA"],[20,0,"NBA"],[20,15,"NFL"],[22,30,"NBA"]];
const S=(d,l)=>l.map(([h,m,lg])=>[et(d,h,m),lg,h+":"+m]);
test("Eastern times survive daylight saving, and late games stay on their own night",()=>{
 assert.equal(new Date(etTime("2026-12-25",12)).toISOString(),"2026-12-25T17:00:00.000Z");assert.equal(new Date(etTime("2026-07-04",12)).toISOString(),"2026-07-04T16:00:00.000Z");
 assert.equal(etDay(Date.parse("2026-12-26T06:30:00Z")),"2026-12-25");
});
test("Christmas: fresh lines land before the noon games, not after",()=>{
 const p=planDay("2026-12-25",S("2026-12-25",xmas),6);assert.equal(p.length,6);assert.equal(p[1].at,etTime("2026-12-25",11,30));
 assert.equal(p.filter(x=>x.pinnacle).length,1);
});
test("no gap is ever long enough to blank the board, whatever the day or budget",()=>{
 const days=[[],[[22,30,"NBA"]],[[13,0,"NFL"]],xmas,[[12,30,"NHL"],[15,0,"NHL"],[19,0,"NHL"],[22,0,"NHL"]],[[9,30,"NFL"],[13,0,"NFL"],[16,5,"NFL"],[16,25,"NFL"],[20,20,"NFL"]]];
 for(const l of days)for(let b=0;b<=9;b++){const p=planDay("2026-12-26",S("2026-12-26",l),b),t=[...p.map(x=>x.at),p[0].at+24*H];
  for(let i=1;i<t.length;i++){assert.ok(t[i]>t[i-1]);assert.ok(t[i]-t[i-1]<=(i===t.length-1?7.8:8)*H,show(p))}assert.ok(p.length<=Math.max(b,5),b+"\n"+show(p))}
});
test("budget: an even share of what's left, and quiet days pass calls on",()=>{
 const n=etTime("2026-12-26",6);assert.equal(dayBudget({month:"2026-12",calls:201,day:"2026-12-26",dayStart:200},n).total,5);
 assert.equal(dayBudget({month:"2026-12",calls:180,day:"2026-12-25",dayStart:175},n).total,9);assert.equal(dayBudget({month:"2026-11",calls:240},etTime("2027-01-01",6)).calls,0);
});
test("deciding: pulls once when due, never twice, never after tip, never on a spent budget",()=>{
 const d="2026-12-25",now=etTime(d,11,35),games=S(d,xmas).map(([start,league,home])=>({start,league,home})),f=u=>({updated:u,games}),u={month:"2026-12",calls:196,day:d,dayStart:195},go=(t,up,us=u,r=[])=>decide(t,f(up),us,null,r);
 assert.ok(go(now,et(d,5,10)).due);assert.equal(go(now,et(d,11,33)).due,null);assert.equal(go(etTime(d,11,58),et(d,5,10)).due,null);
 assert.equal(go(now,et(d,5,10),{...u,calls:238}).due,null);assert.equal(go(now,et(d,5,10),u,[{status:"in_progress",createdAt:et(d,11,34)}]).due,null);
 assert.ok(go(etTime(d,22,40),et(d,19,54)).due); // the last pull still runs after a late start: it keeps the board up overnight
 const failed=[1,2].map(i=>({status:"completed",createdAt:et(d,11,30+i)}));assert.equal(go(now,et(d,5,10),u,failed).due,null);
 assert.equal(go(etTime(d,5,20),et("2026-12-24",21,35)).due,null);assert.ok(go(etTime(d,5,55),et("2026-12-24",21,35)).due);
});
test("games that already started keep the plan steady",()=>{
 const d="2026-12-25",saved={day:d,starts:S(d,xmas)},later={games:[{start:et(d,22,30),league:"NBA",home:"22:30"}]};
 assert.equal(startsFor(d,later,saved).length,8);assert.equal(startsFor("2026-12-26",{games:[]},saved).length,0);
 assert.deepEqual(startsFor(d,{games:[]},null,{NBA:{teams:[{ha:"home",name:"K",time:et(d,12)},{ha:"away",name:"S",time:et(d,12)}]}}).length,1);
});
test("the workflows are wired to the planner",()=>{
 const a=fs.readFileSync(".github/workflows/pull-lines.yml","utf8"),b=fs.readFileSync(".github/workflows/pull-planner.yml","utf8");
 assert.equal([...a.matchAll(/- cron:/g)].length,1);assert.match(a,/PINNACLE_LEDGER: \$\{\{ inputs\.pinnacle_ledger == true \}\}/);assert.match(a,/pull-plan\.json/);assert.match(b,/pinnacle_ledger=/);
});
test("a check waits for a pull that's coming up, so a late GitHub timer can't miss it",()=>{
 const d="2026-12-25",p=planDay(d,S(d,xmas),6);
 assert.equal(waitFor(etTime(d,10,45),p),45*M);assert.equal(waitFor(etTime(d,9,0),p),120*M); // further off: hand over to the next check
 assert.equal(waitFor(etTime(d,4,30),p),71*M);assert.equal(waitFor(etTime(d,11,31),p,"A pull is already running"),10*M);
});
test("checks started one after another make every pull on time all day and night, with no help from GitHub's timer",()=>{
 for(const l of [xmas,[],[[22,30,"NBA"]],[[19,0,"NHL"],[19,30,"NBA"],[20,0,"NBA"],[20,15,"NFL"],[21,0,"NBA"],[21,30,"NHL"],[22,30,"NBA"]]]){
  const d="2026-12-25",games=S(d,l).map(([start,league,home])=>({start,league,home}));let now=etTime(d,5,1),up=now,checks=0;const pulls=[now],end=now+23*H;
  const usage=()=>({month:"2026-12",calls:195+pulls.length,day:d,dayStart:195});
  while(now<end){assert.ok(++checks<60,"spinning");const r=decide(now,{updated:new Date(up).toISOString(),games},usage(),null,[]);
   if(r.due){assert.ok(now-r.due.at<2*M,"late: "+show([r.due]));pulls.push(now);up=now;now+=2*M;continue}
   const w=waitFor(now,r.plan,r.reason);assert.ok(w>0&&w<=120*M);now+=w+5e3}
  const plan=decide(end-H,{updated:new Date(up).toISOString(),games},usage(),null,[]).plan;
  for(let i=1;i<pulls.length;i++)assert.ok(pulls[i]-pulls[i-1]<=8.1*H);assert.ok(pulls.length>=Math.min(plan.length,3)-1&&pulls.length<=10);
 }
});
test("each check starts the next one, and a failure slows it down instead of looping",()=>{
 const y=fs.readFileSync(".github/workflows/pull-planner.yml","utf8");
 assert.match(y,/timeout-minutes: 140/);assert.match(y,/steps\.waited\.outputs\.pull == 'true'/);assert.match(y,/group: pull-planner\n  cancel-in-progress: false/);
 assert.match(y,/!cancelled\(\) && github\.ref == 'refs\/heads\/main'/);assert.match(y,/gh workflow run pull-planner\.yml/);assert.match(y,/BROKEN" = "true" \]; then sleep 900/);
});
