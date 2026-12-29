// Builds static, precomputed ESPN player data for the Prop Smacker website.
// No ESPN key is required. Hard Rock odds are published separately by pull-lines.mjs.
//
// Who gets player data (so props actually show up on the site):
//   1. Each team's regular rotation from its last few games (not just the last game,
//      so a star who rested or sat out one game is still included).
//   2. Every player Hard Rock has posted a prop for in tonight's games (read from
//      lines.json and matched to the ESPN roster by name, nicknames included).
import fs from "node:fs";
import path from "node:path";
import {recordBox} from "./evolution-redistribution.mjs";
import {recordNFLShare} from "./nfl-team-share.mjs";
import {selectEvidenceJobs,LIMITS as EVIDENCE_LIMITS} from "./redistribution-coverage.mjs";
import {parseInjuryFeed} from "./injury-feed.mjs";
import {selectTeamFixtures} from "./team-fixture-priority.mjs";
import {loadSnapIndex,attachSnaps} from "./nfl-snaps.mjs";

const ROOT=process.cwd();
const OUT=path.join(ROOT,"player-data");
const CACHE_FILE=path.join(ROOT,"player-cache.json");
const LINES_FILE=path.join(ROOT,"lines.json");
const LEAGUES={
  nba:{path:"basketball/nba",sk:"basketball_nba",days:1,poolGames:5},
  nfl:{path:"football/nfl",sk:"americanfootball_nfl",days:7,poolGames:3},
  nhl:{path:"hockey/nhl",sk:"icehockey_nhl",days:1,poolGames:5},
  mlb:{path:"baseball/mlb",sk:"baseball_mlb",days:1,poolGames:5},
};
const MIN_GAMES=3;        // fewer than this = not enough history to show a player
const SMALL_SAMPLE=5;     // 3–4 games are shown but flagged ss:1 (small-sample warning)
const DAY=864e5;

const cache=readJson(CACHE_FILE,{});
cache.rosters||={};cache.teamPools||={};cache.playerLogs||={};cache.boxes||={};cache.redistributionBoxes||={};
cache.redistributionAttempts||={};cache.nflShareBoxes||={};
let redistributionRemaining=EVIDENCE_LIMITS.perBuild;
const now=Date.now();
const generatedAt=new Date(now).toISOString();
const hardRock=readJson(LINES_FILE,{games:[]});

function readJson(file,fallback){
  try{return JSON.parse(fs.readFileSync(file,"utf8"))}catch{return fallback}
}
function writeJson(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(value));
}
function ymd(date){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const get=k=>parts.find(x=>x.type===k)?.value||"";
  return get("year")+get("month")+get("day");
}
function mean(values){
  const a=values.filter(Number.isFinite);
  return a.length?a.reduce((sum,n)=>sum+n,0)/a.length:NaN;
}
function num(name,value){
  if(value==null||value==="")return NaN;
  const s=String(value);
  return parseFloat(name.includes("-")?s.split("-")[0]:s);
}
// Whole calendar days off between two games, counted on Eastern-time dates
// (0 = back-to-back). Works for afternoon and night games alike.
function etDayNumber(s){
  const d=ymd(new Date(s));
  return Date.UTC(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8))/DAY;
}
export function restDays(last,date){
  if(!last||!date)return null;
  if(!Number.isFinite(Date.parse(last))||!Number.isFinite(Date.parse(date)))return null;
  return etDayNumber(date)-etDayNumber(last)-1;
}

// ---- name matching (Hard Rock "Last, First" vs ESPN "First Last", nicknames) ----
const SUFFIX=/\b(jr|sr|ii|iii|iv|v)\b/g;
function clean(s){
  return String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"")
    .replace(/[.'’]/g,"").replace(SUFFIX," ").replace(/[^a-z\s-]/g," ").replace(/\s+/g," ").trim();
}
export function splitName(name){
  let s=String(name||"");
  if(s.includes(",")){const [last,...rest]=s.split(",");s=rest.join(" ").trim()+" "+last.trim()}
  const parts=clean(s).split(" ").filter(Boolean);
  return {first:parts[0]||"",last:parts.slice(1).join(" "),full:parts.join("")};
}
// Returns the one person in people ([{n,...}]) who is this name, or null if unsure.
export function matchName(name,people){
  const want=splitName(name);if(!want.full)return null;
  const keyed=people.map(p=>({p,s:splitName(p.n)}));
  const exact=keyed.filter(x=>x.s.full===want.full);
  if(exact.length===1)return exact[0].p;
  const sameLast=keyed.filter(x=>x.s.last&&x.s.last===want.last);
  const nick=sameLast.filter(x=>sameFirstName(x.s.first,want.first)); // Mitch/Mitchell, Alex/Alexander, Max/Maxim
  if(nick.length===1)return nick[0].p;
  return null;
}
const NICKNAMES=[["nick","nicholas","nicolas"],["mike","michael"],["will","william","bill","billy"],["bob","robert","rob","bobby","robbie"],
  ["jim","james","jimmy"],["joe","joseph","joey"],["tony","anthony"],["chris","christopher"],["kenny","kenneth","ken"],
  ["dan","daniel","danny"],["sam","samuel"],["ben","benjamin"],["jake","jacob"],["josh","joshua"],["zach","zachary","zack"],
  ["matt","matthew","mat"],["tom","thomas","tommy"],["dave","david"],["steve","steven","stephen"],["jon","jonathan","john","johnny"],
  ["andy","andrew","drew"],["greg","gregory"],["jeff","jeffrey"],["ed","edward","eddie"],["pat","patrick"],["rick","richard","rich","ricky"]];
function sameFirstName(a,b){
  if(!a||!b)return false;
  if(a===b)return true;
  const [s,l]=a.length<b.length?[a,b]:[b,a];
  if(s.length>=3&&l.startsWith(s))return true;           // Max/Maxim, Alex/Alexander, Mitch/Mitchell
  return NICKNAMES.some(g=>g.includes(a)&&g.includes(b));
}

async function getJSON(url){
  let last;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await fetch(url,{headers:{"User-Agent":"PropSmacker-Data/1.0"},signal:AbortSignal.timeout(25000)});
      if(response.status===429||response.status>=500){
        const retry=Number(response.headers.get("retry-after"));
        await new Promise(r=>setTimeout(r,Number.isFinite(retry)&&retry>0?Math.min(retry*1000,10000):800*(attempt+1)));
        throw new Error("ESPN HTTP "+response.status);
      }
      if(!response.ok)throw new Error("ESPN HTTP "+response.status);
      return await response.json();
    }catch(error){
      last=error;
      if(attempt<2)await new Promise(r=>setTimeout(r,500*(attempt+1)));
    }
  }
  throw last||new Error("ESPN request failed");
}
async function mapLimit(items,limit,fn){
  const out=new Array(items.length);let next=0;
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
    while(true){const i=next++;if(i>=items.length)return;out[i]=await fn(items[i],i)}
  });
  await Promise.all(workers);return out;
}
function teamIdOf(team){return String(team?.id||"")}
function flattenRoster(groups){
  return (groups||[]).flatMap(group=>group?.items||[group]).filter(Boolean);
}

// Roster: who is on the team now (ids) plus names, so Hard Rock props can be matched.
async function fetchRoster(lg,teamId){
  const key=lg+teamId,old=cache.rosters[key];
  if(old&&now-old.t<DAY&&Array.isArray(old.ids)&&Array.isArray(old.ppl))return {ids:new Set(old.ids),ppl:old.ppl};
  try{
    const data=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/teams/"+teamId+"/roster");
    const athletes=flattenRoster(data.athletes)
      .filter(a=>a?.id&&!/free agent|released|waived|retired|suspended/i.test(a.status?.name||""));
    const ppl=athletes.map(a=>({id:String(a.id),n:a.displayName||a.fullName||"",j:a.jersey||"",pos:a.position?.abbreviation||""})).filter(p=>p.n);
    if(ppl.length<10)throw new Error("roster too small ("+ppl.length+")");
    cache.rosters[key]={t:now,ids:ppl.map(p=>p.id),ppl};
    return {ids:new Set(ppl.map(p=>p.id)),ppl};
  }catch(error){
    console.warn("Roster lookup failed",lg,teamId,error.message);
    return old&&Array.isArray(old.ids)?{ids:new Set(old.ids),ppl:old.ppl||[]}:null;
  }
}

// Every player who played in one team's box score, with how much they played.
function boxPlayers(lg,box){
  const out=[];
  const stat=name=>(box.statistics||[]).find(x=>x.name===name||x.type===name);
  if(lg==="nfl"){
    for(const [category,role] of [["passing","qb"],["rushing","rb"],["receiving","wr"]]){
      const s=stat(category);if(!s)continue;
      const yards=(s.labels||[]).indexOf("YDS");
      for(const a of s.athletes||[])if(a.athlete?.id)
        out.push({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",r:role,m:parseFloat(a.stats?.[yards])||0});
    }
  }else if(lg==="nhl"){
    for(const [group,role] of [["forwards","f"],["defenses","d"],["goalies","g"]]){
      const s=stat(group);if(!s)continue;
      const ti=(s.keys||[]).indexOf("timeOnIce");
      for(const a of s.athletes||[]){
        const toi=parseFloat(a.stats?.[ti])||0;
        if(a.athlete?.id&&toi>0)out.push({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",r:role,m:toi});
      }
    }
  }else if(lg==="mlb"){
    const s=stat("batting")||box.statistics?.[0]||{};
    for(const a of s.athletes||[])if(a.athlete?.id&&a.starter&&a.batOrder>0)
      out.push({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",r:"b",m:1,o:a.batOrder});
  }else{
    const s=box.statistics?.[0]||{},minutes=(s.labels||[]).indexOf("MIN");
    for(const a of s.athletes||[]){
      const min=parseFloat(a.stats?.[minutes])||0;
      if(a.athlete?.id&&min>0)out.push({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",r:"p",m:min});
    }
  }
  return out;
}
async function fetchBox(lg,teamId,gameId,gameTime){
  const key=lg+teamId+"|"+gameId;
  if(cache.boxes[key])return cache.boxes[key].p;
  const summary=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/summary?event="+gameId);
  const box=(summary.boxscore?.players||[]).find(x=>teamIdOf(x.team)===String(teamId));
  if(!box)return null; // box score not posted yet; try again next run
  const p=boxPlayers(lg,box);
  cache.boxes[key]={t:now,p};
  if(lg==="nba"){const evidence=recordBox(summary,teamId,gameId,gameTime,Date.now());if(evidence)cache.redistributionBoxes[key]=evidence;}
  if(lg==="nfl"){const evidence=recordNFLShare(summary,teamId,gameId,gameTime,Date.now());if(evidence)cache.nflShareBoxes[key]=evidence;}
  return p;
}
// Pick each team's regulars from its last few games.
export function selectPool(lg,games){
  const agg=new Map();
  games.forEach((players,gi)=>{
    for(const p of players||[]){
      const a=agg.get(p.id)||{id:p.id,n:p.n,j:p.j,r:p.r,gp:0,tot:0,latest:Infinity};
      a.gp++;a.tot+=p.m;a.latest=Math.min(a.latest,gi);
      if(gi<=a.latest){a.n=p.n;a.j=p.j;a.r=p.r}
      agg.set(p.id,a);
    }
  });
  const all=[...agg.values()].sort((a,b)=>b.tot-a.tot);
  const pick=(role,take)=>all.filter(a=>a.r===role).slice(0,take);
  const strip=({id,n,j})=>({id,n,j});
  if(lg==="nba")return all.filter(a=>a.tot/a.gp>=8).slice(0,13).map(strip);
  if(lg==="nhl"){
    const players=[...pick("f",12),...pick("d",6)].map(strip);
    const goalie=all.filter(a=>a.r==="g").sort((a,b)=>a.latest-b.latest)[0];
    if(goalie)players.push({...strip(goalie),gk:1});
    return players;
  }
  if(lg==="nfl")return [...pick("qb",1),...pick("rb",3),...pick("wr",7)].map(strip);
  if(lg==="mlb")return all.filter(a=>a.gp>=2||a.latest===0).sort((a,b)=>b.gp-a.gp).slice(0,12).map(strip);
  return [];
}
// Watchdog teammate-out guard: who actually played, from this team's own verified NBA box scores.
// A hurt player's cached game log can be days stale, so his log dates are not proof he sat. Box scores are.
export function boxPresence(boxes,teamId,ids,at=Date.now(),days=60){
 const team=String(teamId),boxEids=[],played=Object.fromEntries(ids.map(id=>[String(id),[]]));
 for(const b of Object.values(boxes||{})){
  const when=Date.parse(b?.gameTime);
  if(b?.version!==1||String(b.teamId)!==team||!b.players||!Number.isFinite(when)||when>at||when<at-days*864e5)continue;
  const eid=String(b.eventId);if(boxEids.includes(eid))continue;boxEids.push(eid);
  for(const id of Object.keys(played))if(Object.hasOwn(b.players,id))played[id].push(eid);
 }
 return{boxEids,played};
}
// Reuse the existing team schedule request; no new provider traffic.
export function teamScoreHistory(schedule,teamId,at=Date.now()){
 const out=[],seen=new Set();
 const score=x=>{const v=x&&typeof x==="object"?(x.value??x.displayValue):x;return (typeof v==="number"||typeof v==="string"&&/^\d+$/.test(v.trim()))&&Number.isInteger(Number(v))&&Number(v)>=0?Number(v):null;};
 for(const ev of schedule.events||[]){
  const c=ev.competitions?.[0],st=c?.status?.type,eid=String(ev.id||""),d=String(ev.date||c?.date||"");
  if(!eid||seen.has(eid)||!(Date.parse(d)<=at-3*36e5)||st?.completed!==true||st.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(st.name||"")||c.competitors?.length!==2)continue;
  const me=c.competitors.find(x=>String(x.team?.id)===String(teamId)),op=c.competitors.find(x=>x!==me);
  if(!me||!op||!["home","away"].includes(me.homeAway))continue;
  const f=score(me.score),a=score(op.score);if(f===null||a===null)continue;
  seen.add(eid);out.push({eid,d,ha:me.homeAway,o:op.team?.abbreviation||"",for:f,against:a,verifiedFinal:true});
 }
 return out.sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,25);
}
async function recoverRedistributionEvidence(teamId,scoreHistory){
 // Reserve slots synchronously before network awaits, including failed attempts.
 const jobs=selectEvidenceJobs(teamId,scoreHistory,cache.redistributionBoxes,cache.redistributionAttempts,now,redistributionRemaining);
 redistributionRemaining-=jobs.length;
 for(const job of jobs){
  cache.redistributionAttempts[job.key]=now;
  try{
   const summary=await getJSON("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="+job.eventId);
   const evidence=recordBox(summary,job.teamId,job.eventId,job.gameTime,Date.now());
   if(evidence)cache.redistributionBoxes[job.key]=evidence;
  }catch(error){console.warn("Redistribution evidence recovery failed",job.eventId,error.message);}
 }
}
async function fetchTeamPool(lg,teamId){
  const key=lg+teamId,old=cache.teamPools[key];
  const fallback=()=>old?{players:old.players||[],lastDate:old.lastDate||"",lastGameId:old.lastGameId||"",scoreHistory:old.scoreHistory||[],scoreHistoryAt:old.scoreHistoryAt||null}:{players:[],lastDate:"",lastGameId:""};
  try{
    const schedule=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/teams/"+teamId+"/schedule");
    const scoreHistory=teamScoreHistory(schedule,teamId,now),scoreHistoryAt=generatedAt;
    const completed=(schedule.events||[])
      .filter(ev=>ev.competitions?.[0]?.status?.type?.completed)
      .sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
    if(!completed.length)return {players:[],lastDate:"",lastGameId:""};
    const recent=completed.slice(0,LEAGUES[lg].poolGames);
    const latest=recent[0],lastDate=String(latest.date||""),lastGameId=String(latest.id);
    const boxes=[];
    for(const ev of recent){
      try{boxes.push(await fetchBox(lg,teamId,String(ev.id),ev.date))}
      catch(error){console.warn("Box score failed",lg,teamId,ev.id,error.message);boxes.push(null)}
    }
    // Existing cached rotation boxes may predate evidence capture. Recover separately
    // without changing the selected rotation games or historical eligibility gates.
    if(lg==="nba")await recoverRedistributionEvidence(teamId,scoreHistory);
    // forget box scores this team no longer needs
    const keep=new Set(recent.map(ev=>lg+teamId+"|"+ev.id));
    for(const k of Object.keys(cache.boxes))if(k.startsWith(lg+teamId+"|")&&!keep.has(k))delete cache.boxes[k];
    if(boxes.every(b=>b==null))return old?.lastGameId?fallback():{players:[],lastDate,lastGameId};
    const players=selectPool(lg,boxes);
    cache.teamPools[key]={lastGameId,lastDate,players,scoreHistory,scoreHistoryAt};
    return {players,lastDate,lastGameId,scoreHistory,scoreHistoryAt};
  }catch(error){
    console.warn("Team pool lookup failed",lg,teamId,error.message);
    return fallback();
  }
}
async function fetchPlayerLog(lg,player,teamGameId){
  const key=LEAGUES[lg].sk+"|"+player.id,old=cache.playerLogs[key];
  if(old?.ok&&old.teamGameId===teamGameId&&Array.isArray(old.g)&&(lg!=="nba"||old.attemptSchema===1))return old;
  try{
    const data=await getJSON("https://site.web.api.espn.com/apis/common/v3/sports/"+LEAGUES[lg].path+"/athletes/"+player.id+"/gamelog");
    const names=data.names||[],events=data.events||[],rows=[];
    for(const season of data.seasonTypes||[]){
      if(/pre/i.test(season.displayName||""))continue;
      for(const category of season.categories||[])for(const event of category.events||[]){
        if(!event.stats?.length)continue;
        const stats={};
        names.forEach((name,i)=>{const value=num(name,event.stats[i]);if(Number.isFinite(value))stats[name]=value;
          // Preserve the existing made-shot field; capture its separate attempt count for shadow research.
          if(lg==="nba"&&["fieldGoalsMade-fieldGoalsAttempted","threePointFieldGoalsMade-threePointFieldGoalsAttempted","freeThrowsMade-freeThrowsAttempted"].includes(name)){
            const match=String(event.stats[i]??"").trim().match(/^(\d+)\s*-\s*(\d+)$/);
            if(match&&+match[1]<=+match[2])stats[name.split("-")[1]]=+match[2];
          }
        });
        if(stats.minutes==null&&Number.isFinite(stats.timeOnIcePerGame))stats.minutes=stats.timeOnIcePerGame;
        if(stats.minutes===0)continue;
        const meta=events[event.eventId]||{};
        rows.push({eid:String(event.eventId||""),d:meta.gameDate||"",h:meta.atVs==="@"?"a":"h",o:meta.opponent?.abbreviation||"",n:stats});
      }
    }
    rows.sort((a,b)=>b.d.localeCompare(a.d));
    const record={t:now,ok:true,teamGameId,g:rows.slice(0,20),...(lg==="nba"?{attemptSchema:1}:{})};
    cache.playerLogs[key]=record;return record;
  }catch(error){
    console.warn("Game log lookup failed",player.n,error.message);
    return old?.ok?old:{t:now,ok:false,teamGameId,g:[]};
  }
}
async function fetchInjuries(lg){
  try{
    const data=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/injuries");
    return parseInjuryFeed(data,now);
  }catch(error){console.warn("Injury feed failed",lg,error.message);return null}
}
async function fetchDefense(lg){
  try{
    const data=await getJSON("https://site.web.api.espn.com/apis/common/v3/sports/"+LEAGUES[lg].path+"/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=40");
    const names={};
    (data.categories||[]).forEach(category=>{if(category.names?.length&&!names[category.name])names[category.name]=category.names});
    const teams={};
    for(const team of data.teams||[]){
      const own={},opp={},seen={};
      (team.categories||[]).forEach(category=>{
        const keys=names[category.name]||[],target=seen[category.name]?opp:own;seen[category.name]=1;
        (category.values||[]).forEach((value,i)=>{
          const name=keys[i];if(name){if(!(name in target))target[name]=+value;target[category.name+"."+name]=+value}
        });
      });
      teams[team.team?.abbreviation]={own,opp};
    }
    return {t:now,teams};
  }catch(error){console.warn("Defense stats failed",lg,error.message);return null}
}
async function scoreboard(lg){
  const league=LEAGUES[lg],dates=Array.from({length:league.days},(_,i)=>ymd(new Date(now+i*DAY)));
  const dayResults=await mapLimit(dates,4,date=>getJSON("https://site.api.espn.com/apis/site/v2/sports/"+league.path+"/scoreboard?dates="+date).catch(()=>null));
  // If ESPN could not be reached at all, stop: keeping yesterday's file beats publishing an empty one.
  if(dayResults.every(day=>day==null))throw new Error("ESPN scoreboard unreachable");
  const unique=new Map();
  for(const day of dayResults)for(const event of day?.events||[])unique.set(String(event.id),event);
  return [...unique.values()].filter(event=>event.status?.type?.state!=="post");
}
function lineContext(event,teamAb){
  const odds=event.competitions?.[0]?.odds?.[0];
  if(!odds)return {};
  const details=odds.details||"",total=+odds.overUnder||null;
  let spread=null;
  const match=String(details).match(/^([A-Z]{2,4})\s+([-+]?\d+(?:\.\d+)?)/);
  if(match&&Math.abs(parseFloat(match[2]))<100){const value=parseFloat(match[2]);spread=match[1]===teamAb?value:-value}
  else if(/even|pk/i.test(details))spread=0;
  let implied=null;
  if(total!=null&&spread!=null)implied=(total-spread)/2;
  return {ou:total,sp:spread,tt:implied};
}
// Hard Rock game for an ESPN event (same league, same two teams, start within 3 hours).
export function hardRockGame(lg,homeName,awayName,time,games=[...(hardRock.games||[]),...(hardRock.recent||[])]){
  const t=Date.parse(time);
  return games.find(g=>g.league===lg.toUpperCase()&&
    new Set([g.home,g.away]).has(homeName)&&new Set([g.home,g.away]).has(awayName)&&
    Math.abs(Date.parse(g.start)-t)<3*36e5)||null;
}
async function buildLeague(lg){
  const league=LEAGUES[lg];
  const [events,injuryData,defenseData]=await Promise.all([scoreboard(lg),fetchInjuries(lg),fetchDefense(lg)]);
  const teams=[];
  for(const event of events){
    const competition=event.competitions?.[0]||{},competitors=competition.competitors||[];
    const venue=competition.venue||{};
    const tv=[...new Set((competition.broadcasts||[]).flatMap(b=>b.names||[]).concat((competition.geoBroadcasts||[]).map(b=>b.media?.shortName||"")).filter(Boolean))];
    for(const team of competitors){
      const opponent=competitors.find(other=>other!==team);if(!team.team?.id||!opponent?.team?.id)continue;
      teams.push({
        prob:team.probables?.[0]?.athlete?.id?{id:String(team.probables[0].athlete.id),n:team.probables[0].athlete.displayName||team.probables[0].athlete.fullName||"",j:team.probables[0].athlete.jersey||""}:null,
        id:String(team.team.id),oid:String(opponent.team.id),name:team.team.displayName||"",ab:team.team.abbreviation||"",
        opp:opponent.team.abbreviation||"",ha:team.homeAway,time:event.date,live:event.status?.type?.state==="in",
        eid:String(event.id),...lineContext(event,team.team.abbreviation),
        tv,ven:{c:venue.address?.city||"",s:venue.address?.state||"",in:venue.indoor===true,n:venue.fullName||""}
      });
    }
  }
  const uniqueTeams=selectTeamFixtures(teams,lg,now);
  const pools=await mapLimit(uniqueTeams,6,async team=>{
    const [pool,roster]=await Promise.all([fetchTeamPool(lg,team.id),fetchRoster(lg,team.id)]);
    let players=pool.players||[];
    if(roster)players=players.filter(player=>roster.ids.has(String(player.id)));
    if(team.prob&&(lg==="mlb"||lg==="nhl")){
      if(lg==="nhl")players=players.filter(player=>!player.gk);
      if(!players.some(player=>String(player.id)===team.prob.id))players.push({...team.prob,gk:1});
    }
    return {team,pool,roster,players:[...players]};
  });
  const poolByTeam=new Map(pools.map(row=>[row.team.id,row]));

  // Make sure every Hard Rock prop player tonight is included (matched to the team roster).
  let added=0,unmatched=[];
  const hrNameById={};
  for(const event of events){
    const rows=teams.filter(t=>t.eid===String(event.id));
    const home=rows.find(t=>t.ha==="home"),away=rows.find(t=>t.ha==="away");if(!home||!away)continue;
    const game=hardRockGame(lg,home.name,away.name,event.date);if(!game)continue;
    const sides=[poolByTeam.get(home.id),poolByTeam.get(away.id)].filter(Boolean);
    for(const hrName of new Set((game.props||[]).map(p=>p[2]))){
      let found=null,side=null;
      for(const s of sides){const m=matchName(hrName,s.players);if(m){found=m;side=s;break}}
      if(!found)for(const s of sides){const m=matchName(hrName,s.roster?.ppl||[]);if(m){found=m;side=s;break}}
      if(!found){unmatched.push(hrName);continue}
      hrNameById[found.id]=hrName;
      if(!side.players.some(p=>p.id===found.id)){side.players.push({id:found.id,n:found.n,j:found.j||""});added++}
    }
  }
  if(added||unmatched.length)console.log(lg+": added "+added+" Hard Rock prop players; unmatched: "+(unmatched.join(", ")||"none"));

  const rest={};
  for(const row of pools)rest[lg+row.team.id]=row.pool.lastDate||"";
  for(const team of teams){
    team.rest=restDays(rest[lg+team.id],team.time);
    team.oRest=restDays(rest[lg+team.oid],team.time);
    team.outs=[];
  }
  const byPlayer=injuryData?.byPlayer||{};
  const roster=[];
  for(const row of pools){
    // Position from the team's ESPN roster (NBA G/F/C, NFL QB/RB/WR/TE, NHL C/LW/RW/D/G), shown on the P$ cards.
    const posById=new Map((row.roster?.ppl||[]).map(x=>[String(x.id),x.pos||""]));
    for(const player of row.players){
      if(/out|injured reserve/i.test(byPlayer[player.n.toLowerCase()]?.s||""))continue;
      roster.push({...player,pos:player.pos||posById.get(String(player.id))||"",t:row.team,teamGameId:row.pool.lastGameId||""});
    }
  }
  const logs=await mapLimit(roster,8,async player=>{
    if(!player.teamGameId)return null;
    return fetchPlayerLog(lg,player,player.teamGameId);
  });
  // NFL: add offensive snaps / snap % to each game (the NFL's version of minutes).
  if(lg==="nfl"){
    const snapIndex=await loadSnapIndex(now);let matched=0,games=0;
    logs.forEach((log,i)=>{if(log?.ok){games+=log.g.length;matched+=attachSnaps(log.g,roster[i].id,snapIndex)}});
    console.log("nfl: snap counts on",matched,"of",games,"player-games");
  }
  const TP=[];
  roster.forEach((player,i)=>{
    const log=logs[i];if(log?.ok&&log.g.length>=MIN_GAMES){
      const item={id:String(player.id),n:player.n,j:player.j||"",g:log.g,t:player.t};
      if(player.pos)item.pos=player.pos;
      if(player.gk)item.gk=player.gk;
      if(log.g.length<SMALL_SAMPLE)item.ss=1;
      if(hrNameById[item.id])item.hr=hrNameById[item.id];
      TP.push(item);
    }
  });
  if(events.length&&!TP.length)throw new Error("no player game logs came back from ESPN");
  // Add meaningful injured teammates from logs already present in the persistent cache.
  if(injuryData&&lg!=="mlb"){
    for(const team of teams){
      // Read every reported-out player (P.J. Washington, 28 min, sat 6th on Dallas' list on Dec 22 and was missed); the minutes check below keeps the key ones.
      const reported=(injuryData.byTeam[team.name]||[]).filter(item=>/^out/i.test(item.s)&&item.id).slice(0,lg==="nfl"?4:20);
      const presence=lg==="nba"?boxPresence(cache.redistributionBoxes,team.id,reported.map(item=>item.id),now):null;
      if(presence)team.boxEids=presence.boxEids;
      for(const injured of reported){
        const log=cache.playerLogs[league.sk+"|"+injured.id];if(!log?.ok||log.g.length<3)continue;
        const minutes=mean(log.g.slice(0,10).map(game=>game.n.minutes).filter(Number.isFinite));
        if(lg==="nba"&&!(minutes>=22))continue;
        if(lg==="nhl"&&!(minutes>=15))continue;
        const out={n:injured.n,dates:log.g.map(game=>game.d),since:log.g[log.g.length-1]?.d||"",mins:minutes||0};
        if(presence)out.eids=presence.played[String(injured.id)]||[];
        team.outs.push(out);
      }
      team.outs.sort((a,b)=>b.mins-a.mins);
    }
  }
  const list=roster.map(({teamGameId,...player})=>{const copy={...player};delete copy.t;return copy});
  return {
    version:1,league:lg,generatedAt,gameHistory:Object.fromEntries(pools.map(row=>[String(row.team.id),{generatedAt:row.pool.scoreHistoryAt||null,games:row.pool.scoreHistory||[]} ])),status:TP.length+" players in "+events.length+" games · precomputed on the data server",
    t:now,TP,teams,list,INJ:injuryData,DEF:defenseData,REST:rest,GLINES:Object.fromEntries(events.map(event=>{
      const odds=event.competitions?.[0]?.odds?.[0];
      return [String(event.id),odds?{d:odds.details||"",ou:+odds.overUnder||null,t:now}:null];
    }).filter(entry=>entry[1]))
  };
}
function pruneCache(){
  const drop=(obj,maxAge)=>{for(const [k,v] of Object.entries(obj))if(!v?.t||now-v.t>maxAge)delete obj[k]};
  drop(cache.playerLogs,60*DAY);
  drop(cache.rosters,14*DAY);
  drop(cache.boxes,60*DAY);
  drop(cache.redistributionBoxes,60*DAY);
  drop(cache.nflShareBoxes,60*DAY);
  for(const [k,t] of Object.entries(cache.redistributionAttempts))if(!Number.isFinite(t)||now-t>60*DAY)delete cache.redistributionAttempts[k];
}

async function main(){
  let failed=0;
  for(const lg of Object.keys(LEAGUES)){
    console.log("Building",lg);
    try{
      const output=await buildLeague(lg);
      writeJson(path.join(OUT,lg+".json"),output);
      if(lg==="nba")writeJson(path.join(ROOT,"brain","redistribution-history.json"),{version:1,generatedAt:output.generatedAt,boxes:Object.values(cache.redistributionBoxes).filter(b=>Date.parse(b.gameTime)>=now-60*DAY)});
      if(lg==="nfl")writeJson(path.join(ROOT,"brain","nfl-share-history.json"),{version:1,mode:"shadow_only",generatedAt:output.generatedAt,boxes:Object.values(cache.nflShareBoxes).filter(b=>Date.parse(b.gameTime)>=now-60*DAY)});
      console.log(lg+": "+output.TP.length+" players / "+output.teams.length+" team rows");
    }catch(error){
      failed++;
      console.error("::warning::"+lg+" not updated, keeping the last good file: "+error.message);
    }
  }
  pruneCache();
  writeJson(CACHE_FILE,cache);
  console.log("Saved player datasets. ESPN cache entries:",Object.keys(cache.playerLogs).length);
  if(failed===Object.keys(LEAGUES).length)process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname))await main();
