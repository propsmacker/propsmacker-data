import test from "node:test";
import assert from "node:assert/strict";
import {teamScoreHistory} from "../scripts/build-player-data.mjs";
const at=Date.parse("2026-12-04T14:00:00Z");
function event(id,score,status={completed:true,state:"post",name:"STATUS_FINAL"}){return{id,date:"2026-12-03T00:00:00Z",competitions:[{status:{type:status},competitors:[{team:{id:"1"},homeAway:"home",score},{team:{id:"2",abbreviation:"PHI"},homeAway:"away",score:{value:108}}]}]}}
test("prepare only verified completed team scores from existing schedules",()=>{const s={events:[event("1",{displayValue:"115"}),event("2",null),event("3","111",{completed:false,state:"in",name:"STATUS_IN_PROGRESS"}),event("1",115)]};assert.deepEqual(teamScoreHistory(s,"1",at),[{eid:"1",d:"2026-12-03T00:00:00Z",ha:"home",o:"PHI",for:115,against:108,verifiedFinal:true}]);assert.equal(teamScoreHistory(s,"3",at).length,0)});
