// NFL dual-source audit. Aggregate diagnostic only; no changes to the live data or predictions.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
import path from "node:path";
function core(){
 const fields={passingYards:"passing_yards",passingAttempts:"passing_attempts",completions:"passing_completions",passingTouchdowns:"passing_touchdowns",interceptions:"passing_interceptions",rushingYards:"rushing_yards",rushingAttempts:"rushing_attempts",rushingTouchdowns:"rushing_touchdowns",receivingYards:"receiving_yards",receptions:"receptions",receivingTargets:"receiving_targets",receivingTouchdowns:"receiving_touchdowns",longReception:"long_reception",longRushing:"long_rushing",totalTackles:"total_tackles"};
 const num=v=>typeof v==="number"&&Number.isFinite(v);
 const name=s=>String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const team=s=>{const t=String(s||"").toUpperCase();return ({LA:"LAR",WSH:"WAS",JAC:"JAX",OAK:"LV",SD:"LAC",STL:"LAR",ARZ:"ARI",GNB:"GB",KAN:"KC",NWE:"NE",NOR:"NO",SFO:"SF",TAM:"TB"})[t]||t};
 const playerName=p=>name((p?.first_name||"")+" "+(p?.last_name||""));
 const final=g=>g?.status_state==="final";
 const sameGame=(a,b)=>a?.id===b?.id&&final(a)&&final(b);
 const unique=(a)=>a.length===1?a[0]:null;
 function audit(dataset,games,stats,snaps,injuries,now=Date.now()){
  const statsBy=new Map(),snapsBy=new Map(),injBy=new Map();
  const add=(map,k,v)=>{if(k){const a=map.get(k)||[];a.push(v);map.set(k,a)}};
  for(const r of stats)if(final(r.game))add(statsBy,r.game.id+"|"+playerName(r.player),r);
  for(const r of snaps)if(final(r.game))add(snapsBy,r.game.id+"|"+r.player?.id+"|"+team(r.team?.abbreviation),r);
  for(const r of injuries)add(injBy,playerName(r.player)+"|"+team(r.player?.team?.abbreviation),r);
  const report={players:0,eligibleHistory:0,matchedGames:0,matchedPlayers:0,unmatchedGames:0,unmatchedPlayers:0,compared:0,agree:0,disagree:0,missing:0,snapRows:0,injuryMatches:0,byStat:{}};
  const seen=new Set(),players=new Set();
  for(const p of dataset.TP||[]){
   const id=String(p.id||"");if(!id||players.has(id))continue;players.add(id);report.players++;
   if((injBy.get(name(p.n)+"|"+team(p.t?.ab))||[]).length===1)report.injuryMatches++;
   for(const row of p.g||[]){
    const dt=Date.parse(row.d);if(!Number.isFinite(dt)||dt>=now||dt<now-10*864e5)continue;
    const key=id+"|"+dt;if(seen.has(key))continue;seen.add(key);report.eligibleHistory++;
    const currentTeam=team(p.t?.ab),opp=team(row.o);if(!currentTeam||!opp||!["h","a"].includes(row.h)){report.unmatchedGames++;continue}
    const g=unique(games.filter(g=>final(g)&&Math.abs(Date.parse(g.date)-dt)<=3*36e5&&team(g.home_team?.abbreviation)===(row.h==="h"?currentTeam:opp)&&team(g.visitor_team?.abbreviation)===(row.h==="h"?opp:currentTeam)));
    if(!g){report.unmatchedGames++;continue}report.matchedGames++;
    const s=unique((statsBy.get(g.id+"|"+name(p.n))||[]).filter(r=>sameGame(g,r.game)&&team(r.team?.abbreviation)===currentTeam));
    if(!s){report.unmatchedPlayers++;continue}report.matchedPlayers++;
    const snap=unique(snapsBy.get(g.id+"|"+s.player.id+"|"+currentTeam)||[]);
    if(snap&&[snap.offense_snap_pct,snap.defense_snap_pct].some(x=>num(x)&&x>=0&&x<=100))report.snapRows++;
    for(const [a,b] of Object.entries(fields)){
      if(!num(row.n?.[a]))continue;
      const out=report.byStat[a]||={agree:0,disagree:0,missing:0};
      if(!num(s[b])){out.missing++;report.missing++;continue}
      const match=row.n[a]===s[b];out[match?"agree":"disagree"]++;report[match?"agree":"disagree"]++;report.compared++;
    }
   }
  }
  return report;
 }
 return {audit};
}
export const {audit}=core();

async function main(){
 const key=process.env.BALLDONTLIE_API_KEY?.trim();
 if(!key)throw Error("Missing BALLDONTLIE_API_KEY");
 let requests=0;
 async function pages(endpoint,params=[]){
  const out=[],seen=new Set();let cursor=null;
  do {
   if(++requests>150)throw Error("Request budget reached; no partial report published");
   if(requests>1)await new Promise(r=>setTimeout(r,1200));
   const q=new URLSearchParams([...params,["per_page","100"]]);
   if(cursor!=null)q.set("cursor",String(cursor));
   const res=await fetch("https://api.balldontlie.io/nfl/v1/"+endpoint+"?"+q,{headers:{Authorization:key,Accept:"application/json"},signal:AbortSignal.timeout(20000),redirect:"error"});
   if(!res.ok)throw Error(endpoint+" HTTP "+res.status);
   const j=await res.json();if(!Array.isArray(j.data))throw Error(endpoint+" invalid response");
   out.push(...j.data);cursor=j.meta?.next_cursor??null;
   if(cursor!=null){if(seen.has(String(cursor)))throw Error(endpoint+" repeated cursor");seen.add(String(cursor))}
  }while(cursor!=null);
  return out;
 }
 const data=JSON.parse(fs.readFileSync("player-data/nfl.json","utf8")),now=Date.now();
 const age=now-Date.parse(data.generatedAt);
 if(!Array.isArray(data.TP)||!Number.isFinite(age)||age<0||age>24*36e5)throw Error("NFL ESPN dataset missing or stale");
 const dates=Array.from({length:12},(_,i)=>["dates[]",new Date(now-i*864e5).toISOString().slice(0,10)]);
 const games=(await pages("games",dates)).filter(g=>g.status_state==="final");
 const stats=[],snaps=[];
 for(let i=0;i<games.length;i+=5){
  const group=games.slice(i,i+5),ids=group.map(g=>["game_ids[]",String(g.id)]);
  stats.push(...await pages("stats",ids));
  for(const type of [2,3]){
   const subset=group.filter(g=>Boolean(g.postseason)===(type===3)).map(g=>["game_ids[]",String(g.id)]);
   if(subset.length)snaps.push(...await pages("snap_counts",[...subset,["season_type",String(type)]]));
  }
 }
 const injuries=await pages("player_injuries");
 const result=audit(data,games,stats,snaps,injuries,now);
 const output={updated:new Date(now).toISOString(),espnGeneratedAt:data.generatedAt,requests,finalGames:games.length,...result,status:result.compared?"comparison_complete":"insufficient_overlap",notes:["Matched exact normalized name, team, opponent, home/away and kickoff within three hours; ambiguous matches skipped.","Current ESPN team used; historical games before trades may be excluded.","Null is missing, never zero; snap coverage is not an accuracy test.","No raw provider records persisted; no live scoring change."]};
 console.log(JSON.stringify(output,null,2));
 if(!result.compared)throw Error("No comparable NFL statistics");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main();
