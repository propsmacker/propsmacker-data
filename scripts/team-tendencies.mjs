// Team tendencies and defense by position, for player props.
// NFL (free nflverse weekly team + player stats): each offense's plays per game and pass rate,
// and what each defense allows to QBs, RBs, WRs and TEs (per game, vs the league).
// NBA (ESPN game logs already cached by the player-data job + roster positions):
// what each defense allows to guards, forwards and centers, per 36 minutes, vs the league.
// Factors are shrunk toward 1.00 for small samples. Output: brain/team-tendencies.json.
// Research first: the site only uses a factor family after it improved past results (see TEAM-TENDENCIES.md).
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {parseCSV,nflSeason} from "./nfl-snaps.mjs";

const BASE="https://github.com/nflverse/nflverse-data/releases/download";
export const SHRINK_GAMES=4;
// nflverse -> ESPN abbreviations (the site uses ESPN's).
const NFL_AB={LA:"LAR",WAS:"WSH"};
export const nflAb=t=>NFL_AB[t]||t;
const num=x=>{const n=Number(x);return Number.isFinite(n)?n:0};
const round=(x,d=3)=>Math.round(x*10**d)/10**d;
const shrink=(avg,n,league)=>league>0?((avg*n+league*SHRINK_GAMES)/(n+SHRINK_GAMES))/league:1;

// Stats that a defense "allows" to each NFL position group (site market keys).
export const NFL_POS_STATS={
  QB:{passingYards:"passing_yards",completions:"completions",passingTouchdowns:"passing_tds",rushingYards:"rushing_yards"},
  RB:{rushingYards:"rushing_yards",rushingAttempts:"carries",receivingYards:"receiving_yards",receptions:"receptions"},
  WR:{receivingYards:"receiving_yards",receptions:"receptions"},
  TE:{receivingYards:"receiving_yards",receptions:"receptions"}
};

// teamRows/playerRows: nflverse weekly CSV rows. beforeWeek: only use weeks < beforeWeek (for honest backtests).
export function buildNFL(teamRows,playerRows,{beforeWeek=Infinity}={}){
  const reg=r=>r.season_type==="REG"&&num(r.week)<beforeWeek;
  const off={},faced={};
  for(const r of teamRows.filter(reg)){
    const t=nflAb(r.team),o=nflAb(r.opponent_team),wk=num(r.week);
    const pass=num(r.attempts)+num(r.sacks_suffered),run=num(r.carries);
    (off[t]||=[]).push({wk,plays:pass+run,pass});
    (faced[o]||=[]).push({wk,plays:pass+run,pass});
  }
  const summarize=list=>{const s=[...list].sort((a,b)=>b.wk-a.wk),n=s.length,plays=s.reduce((x,g)=>x+g.plays,0),pass=s.reduce((x,g)=>x+g.pass,0),l4=s.slice(0,4),p4=l4.reduce((x,g)=>x+g.plays,0),ps4=l4.reduce((x,g)=>x+g.pass,0);
    return{games:n,plays:n?plays/n:null,passRate:plays?pass/plays:null,passRate4:p4?ps4/p4:null}};
  // Allowed to each position group, per game the defense played.
  const allowed={},gamesBy={};
  for(const r of playerRows.filter(reg)){
    const pg=r.position_group,stats=NFL_POS_STATS[pg];if(!stats)continue;
    const d=nflAb(r.opponent_team),wk=num(r.week);(gamesBy[d]||=new Set()).add(wk);
    const a=((allowed[d]||={})[pg]||={});for(const [k,col] of Object.entries(stats))a[k]=(a[k]||0)+num(r[col]);
  }
  const teams={},leagueOff=summarize(Object.values(off).flat()),leagueFaced=summarize(Object.values(faced).flat());
  const leagueVs={};
  for(const pg of Object.keys(NFL_POS_STATS))for(const k of Object.keys(NFL_POS_STATS[pg])){
    let tot=0,g=0;for(const d of Object.keys(allowed)){tot+=allowed[d]?.[pg]?.[k]||0;g+=gamesBy[d]?.size||0}
    (leagueVs[pg]||={})[k]=g?tot/g:null;
  }
  for(const t of new Set([...Object.keys(off),...Object.keys(allowed)])){
    const o=summarize(off[t]||[]),f=summarize(faced[t]||[]),n=gamesBy[t]?.size||0,vs={};
    for(const pg of Object.keys(NFL_POS_STATS))for(const k of Object.keys(NFL_POS_STATS[pg])){
      const lg=leagueVs[pg][k];if(!lg||!n)continue;
      const avg=(allowed[t]?.[pg]?.[k]||0)/n;(vs[pg]||={})[k]={perGame:round(avg,2),factor:round(shrink(avg,n,lg))};
    }
    teams[t]={off:{games:o.games,plays:o.plays&&round(o.plays,1),passRate:o.passRate&&round(o.passRate),passRate4:o.passRate4&&round(o.passRate4),
      playsFactor:o.plays?round(shrink(o.plays,o.games,leagueOff.plays)):1},
      def:{games:n,playsFaced:f.plays&&round(f.plays,1),passRateFaced:f.passRate&&round(f.passRate),
      playsFacedFactor:f.plays?round(shrink(f.plays,f.games,leagueFaced.plays)):1,
      passFunnel:f.passRate&&leagueFaced.passRate?round(shrink(f.passRate,f.games,leagueFaced.passRate)):1,vs}};
  }
  return{league:{plays:round(leagueOff.plays,1),passRate:round(leagueOff.passRate)},teams};
}

// NBA: logs = [{pos:'G'|'F'|'C', g:[{d,o,n:{minutes,points,totalRebounds,assists}}]}]. Uses games before `before` (ISO).
export const NBA_STATS=["points","totalRebounds","assists"];
export function buildNBA(logs,{before=null}={}){
  const cut=before?Date.parse(before):Infinity,agg={},league={},seen=new Set();
  for(const pl of logs){
    const pos=pl.pos;if(!["G","F","C"].includes(pos))continue;
    for(const g of pl.g||[]){
      const m=num(g.n?.minutes),t=Date.parse(g.d);if(!(m>=10)||!(t<cut)||!g.o)continue;
      const key=pl.id+"|"+g.eid;if(seen.has(key))continue;seen.add(key);
      const a=((agg[g.o]||={})[pos]||={min:0,games:new Set()}),L=(league[pos]||={min:0});
      a.min+=m;L.min+=m;a.games.add(g.eid);
      for(const k of NBA_STATS){a[k]=(a[k]||0)+num(g.n[k]);L[k]=(L[k]||0)+num(g.n[k])}
    }
  }
  const teams={};
  for(const [t,byPos] of Object.entries(agg)){
    const vs={};
    for(const [pos,a] of Object.entries(byPos)){
      const L=league[pos],n=a.games.size;if(!L?.min||!n)continue;
      vs[pos]={games:n};
      for(const k of NBA_STATS){const per36=a[k]/a.min*36,lg=L[k]/L.min*36;vs[pos][k]={per36:round(per36,2),factor:round(shrink(per36,n,lg))}}
    }
    teams[t]={vs};
  }
  return{teams};
}

// Market -> {stat parts} for combos, so a Pts+Reb prop blends the points and rebounds factors.
export const NBA_COMBOS={points:["points"],totalRebounds:["totalRebounds"],assists:["assists"],pr:["points","totalRebounds"],pa:["points","assists"],ra:["totalRebounds","assists"],pra:["points","totalRebounds","assists"]};

function nbaLogsFromCache(cache){
  const pos={};
  for(const [k,r] of Object.entries(cache.rosters||{}))if(k.startsWith("nba"))for(const p of r.ppl||[])if(p.pos)pos[String(p.id)]=p.pos;
  return Object.entries(cache.playerLogs||{}).filter(([k,v])=>k.startsWith("basketball_nba|")&&v?.ok).map(([k,v])=>{const id=k.split("|")[1];return{id,pos:pos[id],g:v.g}});
}
async function fetchText(url){const r=await fetch(url,{headers:{"User-Agent":"propsmacker-data"}});if(!r.ok)throw new Error(url+" "+r.status);return r.text()}

export async function main({root=process.cwd(),now=Date.now(),fetcher=fetchText}={}){
  const out={version:1,mode:"research",generatedAt:new Date(now).toISOString(),nfl:null,nba:null};
  try{
    const s=nflSeason(new Date(now).toISOString());
    const team=parseCSV(await fetcher(BASE+"/stats_team/stats_team_week_"+s+".csv")),player=parseCSV(await fetcher(BASE+"/stats_player/stats_player_week_"+s+".csv"));
    out.nfl={season:s,throughWeek:Math.max(0,...team.map(r=>num(r.week))),...buildNFL(team,player)};
  }catch(error){console.warn("::warning::NFL tendencies unavailable:",error.message)}
  try{
    const cache=JSON.parse(fs.readFileSync(path.join(root,"player-cache.json"),"utf8"));
    out.nba=buildNBA(nbaLogsFromCache(cache));
  }catch(error){console.warn("::warning::NBA tendencies unavailable:",error.message)}
  // Player positions for the site (its player data has no positions): ESPN id -> QB/RB/WR/TE or G/F/C.
  try{
    const cache=JSON.parse(fs.readFileSync(path.join(root,"player-cache.json"),"utf8")),pos={nfl:{},nba:{}};
    for(const [k,r] of Object.entries(cache.rosters||{}))for(const p of r.ppl||[]){
      if(k.startsWith("nfl")){const v=p.pos==="FB"?"RB":p.pos;if(NFL_POS_STATS[v])pos.nfl[p.id]=v}
      else if(k.startsWith("nba")&&["G","F","C"].includes(p.pos))pos.nba[p.id]=p.pos;
    }
    out.pos=pos;
  }catch{}
  const prev=path.join(root,"brain","team-tendencies.json");
  if(!out.nfl||!out.nba||!out.pos){try{const old=JSON.parse(fs.readFileSync(prev,"utf8"));out.nfl||=old.nfl;out.nba||=old.nba;out.pos||=old.pos}catch{}}
  fs.writeFileSync(prev,JSON.stringify(out));
  console.log("team tendencies: NFL",out.nfl?Object.keys(out.nfl.teams).length+" teams through week "+out.nfl.throughWeek:"none","| NBA",out.nba?Object.keys(out.nba.teams).length+" teams":"none");
  return out;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await main();
