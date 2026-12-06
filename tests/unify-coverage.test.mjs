import test from "node:test";
import assert from "node:assert/strict";
import {integrationCoverage} from "../scripts/unify-coverage.mjs";
const at="2026-12-06T20:00:00Z",time="2026-12-06T21:00:00Z";
const lines={games:[{league:"NFL",home:"A",away:"B",start:time},{league:"NFL",home:"C",away:"D",start:time}]};
const players={nfl:{teams:[{ha:"home",name:"A",eid:"1",time},{ha:"away",name:"B",eid:"1",time}]}};
const c={lg:"nfl",eid:"1",time,price:-110,ai:85,features:{hasBook:true,bookLineMatches:true,weather:{status:"unknown"},weatherRisk:"unknown"}};
test("fixture-to-candidate coverage detects unpaired events and inconsistent grade caps",()=>{
 const h=integrationCoverage({at,lines,players,candidates:[c],sourceReads:{"lines.json":{},"player-data/nfl.json":{}},attempts:{nfl:"captured"}}).leagues.nfl;
 assert.equal(h.expectedFixtures,2);assert.equal(h.unmatchedFixtures,1);assert.equal(h.missingCandidateEvents,0);assert.equal(h.missingPricedEvents,0);assert.equal(h.weatherMissingEvents,1);assert.equal(h.weatherGradeConflictEvents,1);assert.equal(h.sourcePinned,true);
});
test("empty snapshot is not treated as complete capture",()=>{
 const h=integrationCoverage({at,lines,players}).leagues.nfl;
 assert.equal(h.attempt,"not_attempted");assert.equal(h.missingCandidateEvents,1);assert.equal(h.missingPricedEvents,1);assert.equal(h.linesPinned,false);
});
