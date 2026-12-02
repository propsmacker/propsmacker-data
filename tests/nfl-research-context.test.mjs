import test from "node:test";
import assert from "node:assert/strict";
import {researchContext} from "../scripts/nfl-research-context.mjs";
test("future exact event and team required; unknowns omitted",()=>{
 const at="2026-12-02T03:00:00Z",t={eid:"2",ab:"TB",time:"2026-12-04T03:00:00Z"},c={event:"2",pid:"1",team:"TB",offenseSignal:1,injury:"unknown"},data={generatedAt:at,TP:[{id:"1",t}]};
 assert.deepEqual(researchContext([c],data,at).players,{"2|1":{team:"TB",kickoff:t.time,role:1,injury:null}});
 assert.deepEqual(researchContext([{...c,team:"NO"}],data,at).players,{});
 assert.deepEqual(researchContext([{...c,offenseSignal:null}],data,at).players,{});
 assert.deepEqual(researchContext([c],data,"2026-12-05T03:00:00Z").players,{});
});
