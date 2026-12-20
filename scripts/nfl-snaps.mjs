// NFL snap counts (offense) from nflverse's free public data (sourced from Pro Football Reference).
// Snaps are the NFL's version of NBA minutes: the site simulates snaps x per-snap production,
// so a player whose role is growing or shrinking is projected from his real workload.
// Matched to ESPN game rows by ESPN player id + game date (US Eastern). Fail-soft: no data, no change.
const BASE="https://github.com/nflverse/nflverse-data/releases/download";

export function parseCSV(text){
  const rows=[];let row=[],cell="",q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=c;continue}
    if(c==='"')q=true;
    else if(c===","){row.push(cell);cell=""}
    else if(c==="\n"){row.push(cell);rows.push(row);row=[];cell=""}
    else if(c!=="\r")cell+=c;
  }
  if(cell!==""||row.length){row.push(cell);rows.push(row)}
  const head=rows.shift()||[];
  return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??""])));
}
// Season the game belongs to (Sep-Feb season starts in its first year).
export function nflSeason(iso){const d=new Date(iso);if(!Number.isFinite(d.getTime()))return null;return d.getUTCMonth()<2?d.getUTCFullYear()-1:d.getUTCFullYear()}
// ESPN game time -> YYYYMMDD in US Eastern (Thursday 8:15 PM ET kickoffs are 01:15Z Friday).
export function etDate(iso){
  const d=new Date(iso);if(!Number.isFinite(d.getTime()))return "";
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));
  return p.year+p.month+p.day;
}
// Index: "espnId|YYYYMMDD" -> {snaps, pct}. Only rows with real offensive snaps.
export function buildSnapIndex(snapRows,playerRows){
  const pfrToEspn=new Map();
  for(const p of playerRows)if(p.pfr_id&&p.espn_id&&/^\d+$/.test(p.espn_id))pfrToEspn.set(p.pfr_id,p.espn_id);
  const index=new Map();
  for(const r of snapRows){
    const espn=pfrToEspn.get(r.pfr_player_id),date=String(r.pfr_game_id||"").slice(0,8),snaps=Number(r.offense_snaps),pct=Number(r.offense_pct);
    if(!espn||!/^\d{8}$/.test(date)||!Number.isFinite(snaps)||snaps<=0)continue;
    index.set(espn+"|"+date,{snaps,pct:Number.isFinite(pct)?pct:null});
  }
  return index;
}
// Participation proof for grading: "espnId|YYYYMMDD" -> total snaps in every phase (offense, defense,
// special teams), including 0. Only players with a known PFR<->ESPN mapping count, and `mapped`
// lists them, so an unmapped player can never look like a player with no snaps.
export function buildParticipationIndex(snapRows,playerRows){
  const pfrToEspn=new Map(),espnToPfr=new Map(),mapped=new Set(),snaps=new Map(),rows=new Map();
  // A conflicting identity mapping cannot prove either activity or absence.
  function link(map,key,value){
    if(!map.has(key))map.set(key,value);
    else if(map.get(key)!==value)map.set(key,null);
  }
  for(const p of playerRows)if(p.pfr_id&&p.espn_id&&/^\d+$/.test(p.espn_id)){
    link(pfrToEspn,p.pfr_id,p.espn_id);link(espnToPfr,p.espn_id,p.pfr_id);
  }
  for(const [pfr,espn] of pfrToEspn)if(espn&&espnToPfr.get(espn)===pfr)mapped.add(espn);
  for(const r of snapRows){
    const espn=pfrToEspn.get(r.pfr_player_id),date=String(r.pfr_game_id||"").slice(0,8);
    if(!mapped.has(espn)||!/^\d{8}$/.test(date))continue;
    const key=espn+"|"+date;
    // A duplicate or unreadable row must never become proof of zero snaps.
    const values=["offense_snaps","defense_snaps","st_snaps"].map(k=>r[k]);
    if(snaps.has(key)||!values.every(v=>/^\d+$/.test(String(v))&&Number.isSafeInteger(Number(v)))){
      rows.delete(key);snaps.set(key,null);continue;
    }
    snaps.set(key,values.reduce((s,v)=>s+Number(v),0));
    rows.set(key,{game:r.pfr_game_id,team:r.team,opp:r.opponent,offense:Number(r.offense_snaps)});
  }
  return{snaps,mapped,rows};
}

// ESPN's receiving table can omit an active blocker. Require a unique player,
// exact matchup, local date, offensive snaps and independent game coverage.
export function offensiveSnapEvidence(part,p,event){
  if(!part?.rows||p.lg!=="nfl"||!event?.final||!p.team||!p.opp||p.team===p.opp||
     !event.teams?.[p.team]||!event.teams?.[p.opp])return null;
  const date=etDate(p.time),player=String(p.pid),row=part.rows.get(player+"|"+date);
  if(!date||!row||row.team!==p.team||row.opp!==p.opp||row.offense<=0||
     !/^\d{9}[a-z]{3}$/.test(row.game))return null;
  const covered=[...new Set(event.active.map(String))].filter(id=>{
    const other=part.rows.get(id+"|"+date);
    return other?.game===row.game&&((other.team===p.team&&other.opp===p.opp)||(other.team===p.opp&&other.opp===p.team));
  }).length;
  if(covered<20)return null;
  return {event:String(p.eid),player,team:p.team,opp:p.opp,date,game:row.game,offenseSnaps:row.offense,covered};
}
// Did this NFL player take zero snaps in this game? Needs the snap data to already cover the game
// (at least 20 of the box score's active players have a row that date). Otherwise unknown (null).
export function noSnapsProof(part,espnId,gameTime,activeIds){
  if(!part?.snaps?.size||!part.mapped?.has(String(espnId)))return null;
  const date=etDate(gameTime);if(!date)return null;
  const covered=[...new Set((activeIds||[]).map(String))].filter(id=>Number.isSafeInteger(part.snaps.get(id+"|"+date))).length;
  if(covered<20)return null;
  const own=part.snaps.get(String(espnId)+"|"+date);
  if(own===null)return null;
  return own===undefined||own===0?{date,covered,snaps:own??0}:false;
}
export async function loadParticipation(now=Date.now(),fetchText=async url=>{const r=await fetch(url,{headers:{"User-Agent":"propsmacker-data"}});if(!r.ok)throw new Error(url+" "+r.status);return r.text()}){
  const season=nflSeason(new Date(now).toISOString());
  try{return buildParticipationIndex(parseCSV(await fetchText(BASE+"/snap_counts/snap_counts_"+season+".csv")),parseCSV(await fetchText(BASE+"/players/players.csv")));}
  catch(error){console.warn("::warning::NFL snap counts unavailable for grading:",error.message);return null;}
}
// Adds n.snaps / n.snapPct to matching game rows. Returns how many rows were matched.
export function attachSnaps(rows,espnId,index){
  let matched=0;
  for(const row of rows||[]){
    const hit=index.get(String(espnId)+"|"+etDate(row.d));
    if(!hit)continue;
    row.n={...row.n,snaps:hit.snaps};if(hit.pct!=null)row.n.snapPct=hit.pct;matched++;
  }
  return matched;
}
// Downloads this season and last season (logs reach back 20 games). Returns an empty index on failure.
export async function loadSnapIndex(now=Date.now(),fetchText=async url=>{const r=await fetch(url,{headers:{"User-Agent":"propsmacker-data"}});if(!r.ok)throw new Error(url+" "+r.status);return r.text()}){
  const season=nflSeason(new Date(now).toISOString());
  try{
    const players=parseCSV(await fetchText(BASE+"/players/players.csv"));
    const snaps=[];
    for(const s of [season-1,season]){
      try{snaps.push(...parseCSV(await fetchText(BASE+"/snap_counts/snap_counts_"+s+".csv")))}
      catch(error){console.warn("Snap counts unavailable for",s,error.message)}
    }
    const index=buildSnapIndex(snaps,players);
    console.log("nfl: snap count index",index.size,"player-games");
    return index;
  }catch(error){
    console.warn("::warning::NFL snap counts unavailable, building without them:",error.message);
    return new Map();
  }
}
