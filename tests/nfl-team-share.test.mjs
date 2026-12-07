import test from "node:test";
import assert from "node:assert/strict";
import {recordNFLShare} from "../scripts/nfl-team-share.mjs";
const date="2026-12-06T18:00Z",at=Date.parse("2026-12-07T20:00Z");
const fixture=()=>({header:{id:"1",competitions:[{id:"1",date,status:{type:{completed:true,state:"post",name:"STATUS_FINAL"}}}]},boxscore:{teams:[{team:{id:"2"},statistics:[{name:"rushingAttempts",displayValue:"20"},{name:"completionAttempts",displayValue:"12/18"}]}],players:[{team:{id:"2"},statistics:[{name:"rushing",labels:["CAR"],totals:["20"],athletes:[{athlete:{id:"10"},stats:["15"]},{athlete:{id:"11"},stats:["5"]}]},{name:"receiving",labels:["REC","TGTS"],totals:["12","16"],athletes:[{athlete:{id:"10"},stats:["4","6"]},{athlete:{id:"12"},stats:["8","10"]}]}]}]}});
const read=x=>recordNFLShare(x,"2","1",date,at);
test("NFL carry and target shares reconcile against explicit denominators",()=>{const b=read(fixture());assert.equal(b.metrics.carry.players["10"].share,.75);assert.equal(b.metrics.target.players["12"].share,.625);assert.equal(b.metrics.target.denominator,16);});
test("Unverified targets never substituted by pass attempts",()=>{const p=fixture();delete p.boxscore.players[0].statistics[1].totals;const b=read(p);assert.equal(b.metrics.target,undefined);assert.ok(b.metrics.carry);});
test("Missing attempts, duplicate players and unfinal games fail closed",()=>{const p=fixture();p.boxscore.players[0].statistics[0].athletes[0].stats[0]="14";p.boxscore.players[0].statistics[1].athletes[1].athlete.id="10";assert.equal(read(p),null);const q=fixture();q.header.competitions[0].status.type.completed=false;assert.equal(read(q),null);assert.equal(recordNFLShare(fixture(),"2","1","2026-12-05T18:00Z",at),null);});
