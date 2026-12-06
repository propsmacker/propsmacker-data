import test from "node:test";
import assert from "node:assert/strict";
import {parseInjuryFeed} from "../scripts/injury-feed.mjs";
import {capture} from "../scripts/evolution-injury.mjs";
const at="2026-12-04T12:00:00Z",t=Date.parse(at),time="2026-12-05T00:00:00Z";
const injury={athlete:{displayName:"Player B",links:[{href:"https://www.espn.com/nba/player/_/id/123/player-b"}]},status:"Out"};
test("explicit empty report survives JSON serialization; missing team stays unknown",()=>{
 const d=JSON.parse(JSON.stringify(parseInjuryFeed({injuries:[{displayName:"Team A",injuries:[]},{displayName:"Team B",injuries:[injury]},{displayName:"Team C"}]},t)));
 assert.deepEqual(d.byTeam["Team A"],[]);assert.equal(d.byTeam["Team B"][0].id,"123");assert.equal(d.byPlayer["player b"].s,"Out");
 assert.equal(d.byTeam["Team C"],undefined);assert.equal(d.byTeam["Team D"],undefined);
});
test("invalid response, malformed rows and duplicate reports fail closed for team coverage",()=>{
 assert.equal(parseInjuryFeed({},t),null);
 const d=parseInjuryFeed({injuries:[{displayName:"A",injuries:[injury,{}]},{displayName:"B",injuries:[]},{displayName:"B",injuries:[injury]}]},t);
 assert.equal(d.byTeam.A,undefined);assert.equal(d.byTeam.B,undefined);assert.equal(d.byPlayer["player b"].s,"Out");
});
test("explicit empty is not_listed, never available; omitted team has no captured context",()=>{
 const c={lg:"nba",model:"sim10k-v2",pid:"1",eid:"2",team:"A",time,k:"points",dir:"over",line:10.5,prob:.6,features:{hasBook:true,bookLineMatches:true,overOdds:-110,underOdds:-110}};
 const d={league:"nba",generatedAt:at,TP:[{id:"1",n:"Player A",t:{eid:"2",ab:"A",name:"Team A",time},g:[]}]};
 assert.equal(capture(c,{...d,INJ:parseInjuryFeed({injuries:[{displayName:"Team A",injuries:[]}]},t)},at).ownStatus,"not_listed");
 assert.equal(capture(c,{...d,INJ:parseInjuryFeed({injuries:[]},t)},at),null);
});
