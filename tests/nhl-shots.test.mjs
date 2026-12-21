// NHL shot data (Dec 21, 2026), using real events from game 2026020577.
import test from "node:test";
import assert from "node:assert/strict";
import {shotsOf,rosterOf} from "../scripts/nhl-shots.mjs";
const pbp={plays:[
  {typeDescKey:"missed-shot",periodDescriptor:{number:1},situationCode:"1551",details:{xCoord:58,yCoord:-27,shotType:"wrist",shootingPlayerId:8481577,eventOwnerTeamId:9}},
  {typeDescKey:"blocked-shot",periodDescriptor:{number:1},details:{xCoord:-54,yCoord:19,blockingPlayerId:8481528,shootingPlayerId:8483506,eventOwnerTeamId:16}},
  {typeDescKey:"goal",periodDescriptor:{number:2},details:{xCoord:80,yCoord:2,shotType:"snap",scoringPlayerId:8478020,eventOwnerTeamId:9}},
  {typeDescKey:"faceoff",details:{}}],
 rosterSpots:[{teamId:9,playerId:8473512,firstName:{default:"Claude"},lastName:{default:"Giroux"},positionCode:"R"}]};
test("shot attempts keep position, type, shooter and result; other events are skipped",()=>{
  const s=shotsOf(pbp);
  assert.equal(s.length,3);
  assert.deepEqual(s[0],[8481577,9,58,-27,"wrist","m",1,"1551"]);
  assert.equal(s[1][5],"b");assert.deepEqual(s[2].slice(0,6),[8478020,9,80,2,"snap","g"]);
});
test("roster maps player id to name, team and position",()=>{assert.deepEqual(rosterOf(pbp)[8473512],["Claude Giroux",9,"R"]);});
