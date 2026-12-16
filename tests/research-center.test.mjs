import test from "node:test";import assert from "node:assert/strict";
import {buildLeague} from "../scripts/research-center.mjs";
const now=Date.parse("2026-12-13T12:00Z");
const g=(eid,o,n,d="2026-11-20T18:00Z")=>({eid,o,d,h:"h",n});
const cache={rosters:{nfl1:{ppl:[{id:"1",pos:"RB"},{id:"2",pos:"RB"},{id:"3",pos:"WR"}]}},playerLogs:{
 "americanfootball_nfl|1":{g:[g("a","BAL",{rushingAttempts:15,rushingYards:90,receptions:2,receivingYards:10}),g("b","BAL",{rushingAttempts:12,rushingYards:40}),g("c","BAL",{rushingAttempts:10,rushingYards:50}),g("old","BAL",{rushingAttempts:20,rushingYards:300},"2025-10-01T18:00Z")]},
 "americanfootball_nfl|2":{g:[g("a","BAL",{rushingAttempts:5,rushingYards:20}),g("d","KC",{rushingAttempts:20,rushingYards:120})]},
 "americanfootball_nfl|3":{g:[g("a","BAL",{receivingTargets:8,receptions:6,receivingYards:70})]}}};
test("RB1 per game vs each defense, this season only",()=>{
 const d=buildLeague("nfl",cache,now);
 assert.equal(d.teams.BAL.RB.games,3);assert.equal(d.teams.BAL.RB.stats.rushingYards.v,60);
 assert.equal(d.teams.KC,undefined);assert.equal(d.teams.BAL.WR,undefined);
});

test("NBA output carries each rostered player's position group for the site's matchup check",()=>{
 const now=Date.parse("2026-12-10T12:00:00Z");
 const c={rosters:{nba1:{ppl:[{id:"10",pos:"PG"},{id:"11",pos:"SF"},{id:"12",pos:"C"},{id:"13",pos:""}]}},playerLogs:{}};
 const d=buildLeague("nba",c,now);
 assert.deepEqual(d.pos,{"10":"G","11":"F","12":"C"});
 assert.equal(buildLeague("nfl",{rosters:{},playerLogs:{}},now).pos,undefined);
});
