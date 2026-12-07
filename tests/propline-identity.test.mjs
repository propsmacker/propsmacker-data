import test from "node:test";
import assert from "node:assert/strict";
import {matchLineups} from "../scripts/propline-identity.mjs";
const at="2026-12-07T20:00:00Z",time="2026-12-08T01:00:00Z";
const home={eid:"7",time,ha:"home",name:"Home",live:false},away={...home,ha:"away",name:"Away"};
const dataset={league:"nba",teams:[home,away],TP:[{id:"42",n:"Player A",t:home}]};
const e={id:"9",home_team:"Home",away_team:"Away",commence_time:time};
const row={player_id:"nba:123",player_name:"Player A",role:"starter",status:"confirmed",since:"2026-12-07T19:50:00Z"};
const team={team:"Home",home:true,status:"confirmed",updated_at:"2026-12-07T19:55:00Z",players:[row]};
const l={games:[{event_id:"9",teams:[team]}]},cw=[{espn_athlete_id:"42",player_id:"nba:123",name:"Player A",team:"Home"}];
test("exact two-team kickoff and provider player ID required",()=>{
 const r=matchLineups(dataset,[e],l,cw,at);assert.equal(r.confirmed,1);assert.equal(r.exactMatchupTime,1);
 assert.equal(matchLineups(dataset,[{...e,espn_event_id:"8"}],l,cw,at).confirmed,0);
 assert.equal(matchLineups(dataset,[e,e],l,cw,at).confirmed,0);
 assert.equal(matchLineups(dataset,[e],l,[],at).confirmed,0);
 assert.equal(matchLineups(dataset,[e],l,[],at).uniqueNameOnly,1);
 assert.equal(matchLineups(dataset,[{...e,commence_time:"2026-12-08T02:00:00Z"}],l,cw,at).confirmed,0);
});
test("future, expected, ambiguous and stale evidence cannot be confirmed",()=>{
 const wrap=(t,p)=>({games:[{event_id:"9",teams:[{...team,...t,players:p}]}]});
 for(const x of [wrap({status:"expected"},[row]),wrap({updated_at:"2026-12-07T21:00:00Z"},[row]),wrap({updated_at:"2026-12-07T11:00:00Z"},[{...row,since:"2026-12-07T10:00:00Z"}]),wrap({},[row,row])]){
  assert.equal(matchLineups(dataset,[e],x,cw,at).confirmed,0);
 }
 assert.equal(matchLineups({...dataset,league:"nhl"},[e],l,[],at).confirmed,0);
});


test("diagnose timestamp errors and missing rosters without promoting them",()=>{
 const wrap=(t,p)=>({games:[{event_id:"9",teams:[{...team,...t,players:p}]}]});
 assert.equal(matchLineups(dataset,[e],wrap({updated_at:"2026-12-07T19:00:00Z"},[row]),cw,at).reversedTimestamp,1);
 assert.equal(matchLineups(dataset,[e],wrap({updated_at:"2026-12-07T21:00:00Z"},[row]),cw,at).futureTimestamp,1);
 assert.equal(matchLineups(dataset,[e],wrap({},[{...row,player_id:"nba:999"}]),cw,at).missingRosterId,1);
 assert.equal(matchLineups(dataset,[e],{games:[]},cw,at).missingGameRow,1);
 assert.equal(matchLineups(dataset,[e],{games:[{event_id:"9",teams:[]}]},cw,at).missingTeamRow,1);
 assert.equal(matchLineups(dataset,[e],wrap({},[{...row,role:"unknown"}]),cw,at).confirmed,0);
});
test("explicit merged aliases accepted only when the lineup row is unique",()=>{
 const alias={...e,merged_from_event_ids:["8"]},old={games:[{event_id:"8",teams:[team]}]};
 assert.equal(matchLineups(dataset,[alias],old,cw,at).confirmed,1);
 assert.equal(matchLineups(dataset,[alias],old,cw,at).mergedEventId,1);
 assert.equal(matchLineups(dataset,[alias],{games:[...old.games,...l.games]},cw,at).confirmed,0);
});
