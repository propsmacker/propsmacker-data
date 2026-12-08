import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {buildNFL,buildNBA,nflAb,main} from "../scripts/team-tendencies.mjs";
const team=[
 {season_type:"REG",week:"1",team:"SEA",opponent_team:"LA",attempts:"30",sacks_suffered:"2",carries:"28"},
 {season_type:"REG",week:"1",team:"LA",opponent_team:"SEA",attempts:"40",sacks_suffered:"0",carries:"20"},
 {season_type:"REG",week:"2",team:"SEA",opponent_team:"WAS",attempts:"35",sacks_suffered:"1",carries:"25"},
 {season_type:"REG",week:"2",team:"WAS",opponent_team:"SEA",attempts:"25",sacks_suffered:"1",carries:"30"}];
const player=[
 {season_type:"REG",week:"1",position_group:"TE",team:"LA",opponent_team:"SEA",receiving_yards:"20",receptions:"2"},
 {season_type:"REG",week:"1",position_group:"TE",team:"SEA",opponent_team:"LA",receiving_yards:"80",receptions:"7"},
 {season_type:"REG",week:"2",position_group:"TE",team:"WAS",opponent_team:"SEA",receiving_yards:"30",receptions:"3"},
 {season_type:"REG",week:"2",position_group:"TE",team:"SEA",opponent_team:"WAS",receiving_yards:"70",receptions:"6"},
 {season_type:"REG",week:"3",position_group:"TE",team:"LA",opponent_team:"SEA",receiving_yards:"999",receptions:"99"}];
test("maps nflverse team codes to ESPN",()=>{assert.equal(nflAb("LA"),"LAR");assert.equal(nflAb("WAS"),"WSH");assert.equal(nflAb("SEA"),"SEA")});
test("NFL: offense volume, pass rate and defense vs TEs, shrunk toward 1 and never peeking ahead",()=>{
  const r=buildNFL(team,player,{beforeWeek:3});
  assert.equal(r.teams.SEA.off.plays,60.5);assert.ok(Math.abs(r.teams.SEA.off.passRate-68/121)<1e-3);
  const sea=r.teams.SEA.def.vs.TE.receivingYards,lar=r.teams.LAR.def.vs.TE.receivingYards;
  assert.equal(sea.perGame,25);assert.ok(sea.factor<1&&sea.factor>.6,String(sea.factor)); // stingy, but shrunk
  assert.ok(lar.factor>1);
});
test("NBA: per-36 allowed by position, only games before the cutoff",()=>{
  const logs=[{id:"1",pos:"C",g:[{eid:"a",d:"2026-12-01T00:00:00Z",o:"BOS",n:{minutes:36,points:10,totalRebounds:8,assists:2}},{eid:"b",d:"2026-12-05T00:00:00Z",o:"BOS",n:{minutes:36,points:99,totalRebounds:99,assists:99}}]},
              {id:"2",pos:"C",g:[{eid:"c",d:"2026-12-01T00:00:00Z",o:"MIA",n:{minutes:36,points:30,totalRebounds:16,assists:4}}]}];
  const r=buildNBA(logs,{before:"2026-12-03T00:00:00Z"});
  assert.equal(r.teams.BOS.vs.C.points.per36,10);assert.ok(r.teams.BOS.vs.C.points.factor<1);assert.ok(r.teams.MIA.vs.C.points.factor>1);
});
test("job writes the file, adds positions and keeps the last good data when a source is down",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tt-"));fs.mkdirSync(path.join(dir,"brain"));
  fs.writeFileSync(path.join(dir,"player-cache.json"),JSON.stringify({rosters:{nfl1:{ppl:[{id:"9",pos:"TE"},{id:"8",pos:"LB"}]},nba1:{ppl:[{id:"1",pos:"C"}]}},playerLogs:{}}));
  fs.writeFileSync(path.join(dir,"brain","team-tendencies.json"),JSON.stringify({nfl:{teams:{OLD:{}}}}));
  const out=await main({root:dir,fetcher:async()=>{throw new Error("offline")}});
  assert.deepEqual(out.nfl,{teams:{OLD:{}}});assert.deepEqual(out.pos,{nfl:{"9":"TE"},nba:{"1":"C"}});
});
