// Teammate regrade (Dec 22, 2026): a teammate ruled out after a pick is first logged must still be tracked.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {mergeSnapshot} from "../scripts/snapshot-picks.mjs";
const pick=(features,x={})=>({lg:"nba",eid:"1",pid:"2",k:"pa",dir:"under",time:"2026-12-23T03:30Z",line:15.5,price:-130,ai:80,rating:"Strong",features:{overOdds:100,underOdds:-130,...features},...x});
test("a regrade that arrives later is kept on last; first stays as logged",()=>{
  const days={},g={policy:"teammate-regrade-v1",teammate:"Stephen Curry",agree:false,dropped:true};
  mergeSnapshot(days,[pick({})],"2026-12-22T19:00:00Z");mergeSnapshot(days,[pick({teammateRegrade:g},{ai:52,rating:"Lean"})],"2026-12-22T23:00:00Z");
  const r=days["2026-12-22"].picks["nba|1|2|pa|under"];
  assert.equal("teammateRegrade" in r.first,false);assert.equal(r.first.rating,"Strong");assert.deepEqual(r.last.teammateRegrade,g);assert.equal(r.last.rating,"Lean");
});
test("NBA and NHL read the whole injury list, not the first four",()=>{
  assert.match(fs.readFileSync(new URL("../scripts/build-player-data.mjs",import.meta.url),"utf8"),/slice\(0,lg==="nfl"\?4:20\)/);
});
