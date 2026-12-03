import test from "node:test";
import assert from "node:assert/strict";
import {benchmarkBudget,compareBooks} from "../scripts/pinnacle-benchmark.mjs";
const now=Date.parse("2026-12-03T15:00:00Z");
const info={42:{prop:true,period:"result",line:15.5,outcomes:{1:"Over",2:"Under"}}};
const fixture=(book,over=2,under=2)=>({fixtureId:"a",tournamentId:1,participant1Id:1,participant2Id:2,statusId:0,startTime:"2026-12-04T00:00:00Z",bookmakerOdds:{[book]:{markets:{42:{outcomes:{1:{players:{9:{playerName:"Player",price:over}}},2:{players:{9:{playerName:"Player",price:under}}}}}}}}});
test("reserve scheduled primary requests and a five-call buffer",()=>{
 assert.equal(benchmarkBudget(21,240,new Date(now)),true);
 assert.equal(benchmarkBudget(32,240,new Date(now)),false);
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
