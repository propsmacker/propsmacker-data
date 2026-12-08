import test from "node:test";
import assert from "node:assert/strict";
import {parseCSV,etDate,nflSeason,buildSnapIndex,attachSnaps,loadSnapIndex} from "../scripts/nfl-snaps.mjs";
const players=parseCSV('gsis_id,display_name,pfr_id,espn_id\n00-1,"Williams, Kyren",WillKy00,4430737\n00-2,No Espn,NoneXx00,\n');
const snaps=parseCSV("game_id,pfr_game_id,season,week,player,pfr_player_id,offense_snaps,offense_pct\n2026_14_LA_ARI,202612040crd,2026,14,Kyren Williams,WillKy00,30,0.57\n2026_13_X_Y,202611260ram,2026,13,Kyren Williams,WillKy00,38,0.49\n2026_13_X_Y,202611260ram,2026,13,No Espn,NoneXx00,20,0.3\n2026_13_X_Y,202611260ram,2026,13,Kyren Williams,WillKy00,0,0\n");
test("parses quoted CSV cells",()=>assert.equal(players[0].display_name,"Williams, Kyren"));
test("game dates use US Eastern, so Thursday night games keep their local date",()=>{
  assert.equal(etDate("2026-12-05T01:15:00.000+00:00"),"20261204");
  assert.equal(etDate("2026-12-06T21:25:00.000+00:00"),"20261206");
  assert.equal(nflSeason("2027-01-10T18:00:00Z"),2026);assert.equal(nflSeason("2026-09-13T17:00:00Z"),2026);
});
test("matches snaps to ESPN rows by player id and date; skips unmapped players",()=>{
  const idx=buildSnapIndex(snaps,players);assert.equal(idx.size,2);
  const rows=[{d:"2026-12-05T01:15:00.000+00:00",n:{rushingYards:14}},{d:"2026-11-26T21:30:00.000+00:00",n:{}},{d:"2026-11-15T18:00:00.000+00:00",n:{}}];
  assert.equal(attachSnaps(rows,"4430737",idx),2);
  assert.deepEqual(rows[0].n,{rushingYards:14,snaps:30,snapPct:.57});
  assert.equal(rows[2].n.snaps,undefined);
});
test("fails soft when the source is down",async()=>{
  const idx=await loadSnapIndex(Date.parse("2026-12-08T12:00:00Z"),async()=>{throw new Error("offline")});
  assert.equal(idx.size,0);
});
