import test from "node:test";
import assert from "node:assert/strict";
import {capture,evaluate} from "../scripts/evolution-injury.mjs";
import {mergeSnapshot} from "../scripts/snapshot-picks.mjs";
const at="2026-12-04T12:00:00Z",time="2026-12-05T00:00:00Z";
const c={lg:"nba",model:"sim10k-v2",pid:"1",eid:"2",team:"X",k:"points",time,dir:"over",line:10.5,prob:.6,features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110}};
const d={league:"nba",generatedAt:"2026-12-04T11:00:00Z",INJ:{t:Date.parse("2026-12-04T11:00:00Z"),byTeam:{Team:[{id:"1",n:"A",s:"Questionable"},{id:"3",n:"B",s:"Out"}]}},TP:[{id:"1",n:"A",t:{eid:"2",ab:"X",name:"Team",time,outs:[{n:"B",mins:30}]},g:[]}]};
const w=capture(c,d,at);
const entry=()=>({pick:{...c,first:{at,line:c.line,prob:c.prob,injuryContext:w}},result:{r:"W",v:12,at:"2026-12-05T04:00:00Z"},day:"2026-12-04"});
test("capture named and ID-matched injury risks, not confirmed lineup",()=>{assert.equal(w.ownStatus,"uncertain");assert.equal(w.rotationMinutes,30);assert.equal(w.probability,.55);assert.equal(capture(c,{...d,INJ:{...d.INJ,byTeam:{}}},at),null);const noOwn={...d,INJ:{...d.INJ,byTeam:{Team:[]}}};assert.equal(capture(c,noOwn,at).ownStatus,"not_listed")});
test("reject stale, future and wrong-event data",()=>{assert.equal(capture(c,{...d,generatedAt:"2026-12-04T13:00:00Z"},at),null);assert.equal(capture(c,{...d,INJ:{...d.INJ,t:Date.parse("2026-12-03T12:00:00Z")}},at),null);assert.equal(capture({...c,eid:"3"},d,at),null)});
test("paired uncertainty test and no promotion on small sample",()=>{const e=entry();const a=evaluate([e]);assert.equal(a.all.n,1);assert.equal(a.all.challengerBrier,.2025);assert.equal(a.all.status,"collecting_data");e.result.r="L";assert.equal(evaluate([e]).all.n,0)});
test("preserve first context and track subsequent pregame change",()=>{const days={};mergeSnapshot(days,[{...c,injuryContext:w}],at);const later="2026-12-04T18:00:00Z";const updated={...d,INJ:{...d.INJ,t:Date.parse(later),byTeam:{Team:[{id:"1",n:"A",s:"Available"}]}}};const w2=capture(c,updated,later);mergeSnapshot(days,[{...c,injuryContext:w2}],later);const p=Object.values(Object.values(days)[0].picks)[0];assert.equal(p.first.injuryContext.ownStatus,"uncertain");assert.equal(p.last.injuryContext.ownStatus,"available");assert.equal(evaluate([{pick:p,day:"2026-12-04"}]).coverage.lateStatusChanges,1)});
test("never retrofit older first snapshot",()=>{const days={};mergeSnapshot(days,[c],at);const later="2026-12-04T18:00:00Z";mergeSnapshot(days,[{...c,injuryContext:capture(c,d,later)}],later);const p=Object.values(Object.values(days)[0].picks)[0];assert.equal(p.first.injuryContext,undefined);assert.equal(p.last.injuryContext.ownStatus,"uncertain");assert.equal(evaluate([{pick:p,day:"2026-12-04"}]).coverage.missingFirst,1)});


import {availabilityEvidence} from "../scripts/availability-evidence.mjs";
import {audit as unifyAudit} from "../scripts/unify-context.mjs";
import {parseInjuryFeed} from "../scripts/injury-feed.mjs";
test("injury comments are review leads, not verified limits",()=>{
 const feed=parseInjuryFeed({injuries:[{displayName:"Team",injuries:[{athlete:{displayName:"A",links:[{href:"https://www.espn.com/nba/player/_/id/1/a"}]},status:"Questionable",shortComment:"A minutes restriction is possible."}]}]},d.INJ.t);
 const dataset={...d,INJ:feed},x=availabilityEvidence(c,dataset,null,at);
 assert.equal(x.lineupStatus,"unverified");assert.equal(x.minutesRestriction,"unverified");assert.equal(x.restrictionLead.status,"review_required");
 assert.equal(availabilityEvidence({...c,pid:"9"},dataset,null,at).restrictionLead,null);
 const a=unifyAudit([{...c,injuryContext:w}],null,at,{nba:dataset});
 assert.equal(a.availability.minutes_restriction_review_lead,1);assert.equal(a.availability.minutes_restriction_unverified,1);
});
test("reviewed evidence must be fresh, source-linked, exact and unique",()=>{
 const record={league:"nba",event:"2",player:"1",team:"X",kickoff:time,issuedAt:"2026-12-04T10:00:00Z",reviewedAt:"2026-12-04T11:00:00Z",type:"minutes",status:"limit",maxMinutes:24,url:"https://www.nba.com/news/example",excerpt:"The coach confirms a maximum of 24 minutes."};
 const reg=records=>({version:1,records});
 const a=availabilityEvidence(c,d,reg([record,{...record,type:"lineup",status:"starter"}]),at);
 assert.equal(a.minutesRestriction,"confirmed_limit");assert.equal(a.maxMinutes,24);assert.equal(a.lineupStatus,"confirmed_starter");
 for(const rows of [[{...record,player:"9"}],[{...record,event:"9"}],[{...record,issuedAt:"2026-12-03T08:00:00Z"}],[{...record,reviewedAt:"2026-12-04T13:00:00Z"}],[{...record,url:"https://example.com/news"}],[record,record]]){
  assert.equal(availabilityEvidence(c,d,reg(rows),at).minutesRestriction,"unverified");
 }
});
test("first availability snapshot remains frozen and NFL is not subject to NBA minutes coverage",()=>{
 const nfl={...c,lg:"nfl"};const report=unifyAudit([nfl],null,at);
 assert.equal(report.availability.lineup_unverified,1);assert.equal(report.availability.minutes_restriction_unverified,undefined);
 const days={};mergeSnapshot(days,[{...c,unifyAvailability:{lineupStatus:"unverified"}}],at);
 mergeSnapshot(days,[{...c,unifyAvailability:{lineupStatus:"confirmed_starter"}}],"2026-12-04T18:00:00Z");
 const row=Object.values(Object.values(days)[0].picks)[0];
 assert.equal(row.first.unifyAvailability.lineupStatus,"unverified");assert.equal(row.last.unifyAvailability.lineupStatus,"confirmed_starter");
});
