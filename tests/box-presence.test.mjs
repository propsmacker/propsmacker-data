import test from "node:test";
import assert from "node:assert/strict";
import {boxPresence} from "../scripts/build-player-data.mjs";
const at=Date.parse("2026-12-18T20:00:00Z");
const box=(eid,teamId,players,gameTime)=>({version:1,teamId,eventId:eid,gameTime,players});
test("box presence lists this team's verified games and who played in them",()=>{
  const boxes={a:box("1","30",{"9":30,"7":18},"2026-12-17T00:00:00.000Z"),b:box("2","30",{"7":32},"2026-12-15T00:00:00.000Z"),
    c:box("3","25",{"9":31},"2026-12-16T00:00:00.000Z"),old:box("4","30",{"7":20},"2026-09-01T00:00:00.000Z")};
  const r=boxPresence(boxes,"30",["9"],at);
  assert.deepEqual(r.boxEids.sort(),["1","2"]);
  assert.deepEqual(r.played["9"],["1"]); // played game 1, sat game 2; other team and old games ignored
});
test("a game played after the snapshot time is not used",()=>{
  const r=boxPresence({a:box("1","30",{"9":30},"2026-12-19T00:00:00.000Z")},"30",["9"],at);
  assert.deepEqual(r.boxEids,[]);
});
