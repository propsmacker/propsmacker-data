import test from "node:test";
import assert from "node:assert/strict";
import {capture,recordBox,evaluate} from "../scripts/evolution-redistribution.mjs";
const at="2026-12-04T13:00:00Z",time="2026-12-05T00:00:00Z",generatedAt="2026-12-04T12:00:00Z";
const c={lg:"nba",model:"sim10k-v2",k:"points",pid:"1",eid:"99",team:"ATL",time,dir:"over",line:15.5,features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110}};
function fixture(){
 const boxes=[],g=[];
 for(let i=0;i<8;i++){const gameTime=new Date(Date.parse("2026-11-30T00:00:00Z")-i*864e5).toISOString(),eventId=String(i+100),present=i>=3;
 boxes.push({version:1,teamId:"10",eventId,gameTime,t:Date.parse(generatedAt),players:{"1":30,...(present?{"2":32}:{})}});
 g.push({eid:eventId,d:gameTime,n:{minutes:30,points:present?10:22,fieldGoalsAttempted:present?8:17,freeThrowsAttempted:2}});
 }
 return {d:{league:"nba",generatedAt,INJ:{t:Date.parse(generatedAt),byTeam:{Atlanta:[{id:"2",n:"Teammate",s:"Out"}]}},TP:[{id:"1",n:"Player",t:{id:"10",eid:"99",ab:"ATL",name:"Atlanta",time},g}]},h:{version:1,generatedAt,boxes}};
}
test("with-without context needs positive historical evidence and shrinkage",()=>{const {d,h}=fixture();const w=capture(c,d,h,at);assert.equal(w.reason,"eligible");assert.equal(w.nWith,5);assert.equal(w.nWithout,3);assert.ok(w.exposureWithout>w.exposureWith);assert.ok(w.probability>w.neutralProbability);assert.ok(w.probability-w.neutralProbability<=.075001)});
test("missing team report and inadequate matched games do not imply absence",()=>{const {d,h}=fixture();assert.equal(capture(c,d,{...h,boxes:h.boxes.slice(0,4)},at).reason,"insufficient_matched_with_without_history");assert.equal(capture(c,{...d,INJ:{...d.INJ,byTeam:{}}},h,at).reason,"no_team_injury_report");assert.equal(capture(c,d,{...h,generatedAt:"2020-01-01"},at).reason,"stale_or_missing_context")});
test("box participation requires complete final team minutes",()=>{const g="2026-12-01T00:00:00Z",status={completed:true,state:"post",name:"STATUS_FINAL"},athletes=Array.from({length:8},(_,i)=>({athlete:{id:String(i+1)},stats:["30:00"]}));const payload={header:{id:"2",competitions:[{id:"2",status:{type:status}}]},boxscore:{players:[{team:{id:"10"},statistics:[{labels:["MIN"],athletes}]}]}};assert.equal(recordBox(payload,"10","2",g,Date.parse(at)).players["1"],30);assert.equal(recordBox(payload,"11","2",g,Date.parse(at)),null);athletes.pop();assert.equal(recordBox(payload,"10","2",g,Date.parse(at)),null)});
test("unverified results cannot enter research",()=>{const {d,h}=fixture();const w=capture(c,d,h,at);assert.equal(evaluate([{pick:{...c,evolutionRedistribution:w},result:{r:"W",v:22},day:"2026-12-04"}]).all.n,0)});

function usageBox(){
 const athletes=Array.from({length:8},(_,i)=>({athlete:{id:String(i+1)},stats:["30:00","5-10","1-2","1"]}));
 return {header:{id:"2",competitions:[{id:"2",status:{type:{completed:true,state:"post",name:"STATUS_FINAL"}}}]},boxscore:{players:[{team:{id:"10"},statistics:[{labels:["MIN","FG","FT","TO"],athletes}]}],teams:[{team:{id:"10"},statistics:[{name:"fieldGoalsMade-fieldGoalsAttempted",displayValue:"40-80"},{name:"freeThrowsMade-freeThrowsAttempted",displayValue:"8-16"},{name:"turnovers",displayValue:"8"}]}]}};
}
test("NBA usage uses reconciled final team totals and team minutes",()=>{
 const p=usageBox(),b=recordBox(p,"10","2","2026-12-01T00:00:00Z",Date.parse(at));
 assert.equal(b.usage.method,"box_score_usg_estimate");
 assert.equal(b.usage.teamMinutes,240);assert.equal(b.usage.fga,80);
 assert.equal(b.usage.players["1"].estimatedUSGPct,20);
});
test("Missing or mismatched team denominators leave original participation evidence intact",()=>{
 const p=usageBox();p.boxscore.teams[0].statistics[0].displayValue="40-81";
 const b=recordBox(p,"10","2","2026-12-01T00:00:00Z",Date.parse(at));assert.equal(b.players["1"],30);assert.equal(b.usage,undefined);
 const q=usageBox();q.boxscore.teams=[];assert.equal(recordBox(q,"10","2","2026-12-01T00:00:00Z",Date.parse(at)).usage,undefined);
 const z=usageBox();z.boxscore.players[0].statistics[0].athletes[0].stats[3]="-";assert.equal(recordBox(z,"10","2","2026-12-01T00:00:00Z",Date.parse(at)).usage,undefined);
});

test("Whole-minute ESPN rounding permits 238 observed minutes but not missing counting statistics",()=>{
 const p=usageBox(),cat=p.boxscore.players[0].statistics[0];p.header.competitions[0].status.period=4;
 cat.athletes.forEach((a,i)=>a.stats[0]=i<2?"29":"30");
 const read=()=>recordBox(p,"10","2","2026-12-01T00:00:00Z",Date.parse(at));
 const b=read();assert.equal(b.usage.teamMinutes,240);assert.equal(b.usage.observedPlayerMinutes,238);assert.equal(b.usage.minuteRoundingAllowance,4);
 cat.athletes[0].stats[3]="0";assert.equal(read().usage,undefined);
 cat.athletes[0].stats[3]="1";cat.athletes[0].stats[0]="25";assert.equal(read().usage,undefined);
 cat.athletes.forEach((a,i)=>a.stats[0]=i<2?"29:00":"30:00");assert.equal(read().usage,undefined);
 cat.athletes.forEach(a=>a.stats[0]="30");p.header.competitions[0].status.period=5;assert.equal(read().usage,undefined);
});
