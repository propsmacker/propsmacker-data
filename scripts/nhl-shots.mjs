// NHL shot data from the NHL's public play-by-play feed (Dec 21, 2026). Research only: not used for picks.
// Keeps every unblocked and blocked shot attempt with rink position, shot type, shooter and result, plus each game's
// roster, so an expected-goals model can be fit and tested once P$ has enough graded NHL picks.
// Plain requests with P$'s usual User-Agent.
import fs from "node:fs";
import {pathToFileURL} from "node:url";

export const FILE="shot-profiles/nhl.json";
const UA={"User-Agent":"PropSmacker-Data/1.0"},sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SEASON_START="2026-10-01";
const RESULT={"goal":"g","shot-on-goal":"s","missed-shot":"m","blocked-shot":"b"};
async function getJSON(url){
  for(let a=0;a<3;a++){
    try{const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(25000)});
      if(r.status===429||r.status>=500){await sleep(1500*(a+1));continue}
      if(!r.ok)return null;return await r.json()}catch{await sleep(1000*(a+1))}
  }
  return null;
}
// Compact shot rows: [shooterId, teamId, x, y, shotType, result g/s/m/b, period, situationCode]
export function shotsOf(pbp){
  const shots=[];
  for(const p of pbp?.plays||[]){
    const r=RESULT[p.typeDescKey],d=p.details||{};if(!r)continue;
    const who=d.shootingPlayerId??d.scoringPlayerId;if(who==null||!Number.isFinite(d.xCoord)||!Number.isFinite(d.yCoord))continue;
    shots.push([who,d.eventOwnerTeamId??null,d.xCoord,d.yCoord,d.shotType||null,r,p.periodDescriptor?.number??null,p.situationCode??null]);
  }
  return shots;
}
export function rosterOf(pbp){
  const out={};
  for(const s of pbp?.rosterSpots||[])out[s.playerId]=[`${s.firstName?.default||""} ${s.lastName?.default||""}`.trim(),s.teamId,s.positionCode];
  return out;
}
export async function run({file=FILE,today=new Date()}={}){
  const out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{version:1,games:{}};
  let added=0;
  for(let d=new Date(SEASON_START+"T12:00:00Z");d<today;d=new Date(d.getTime()+864e5)){
    const sc=await getJSON(`https://api-web.nhle.com/v1/score/${d.toISOString().slice(0,10)}`);await sleep(250);
    for(const g of sc?.games||[]){
      if(out.games[g.id]||!/OFF|FINAL/.test(g.gameState||"")||g.gameType!==2)continue;
      const pbp=await getJSON(`https://api-web.nhle.com/v1/gamecenter/${g.id}/play-by-play`);await sleep(300);
      if(!pbp?.plays?.length)continue;
      out.games[g.id]={date:g.startTimeUTC,home:g.homeTeam?.abbrev,away:g.awayTeam?.abbrev,homeId:g.homeTeam?.id,awayId:g.awayTeam?.id,roster:rosterOf(pbp),shots:shotsOf(pbp)};added++;
    }
  }
  out.updated=new Date().toISOString();
  fs.mkdirSync("shot-profiles",{recursive:true});fs.writeFileSync(file,JSON.stringify(out)+"\n");
  console.log(`NHL shots: ${added} new games, ${Object.keys(out.games).length} games saved.`);
  return out;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)await run();
