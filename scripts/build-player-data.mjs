// Builds static, precomputed ESPN player data for the Prop Smacker website.
// No ESPN key is required. Hard Rock odds are published separately by pull-lines.mjs.
import fs from "node:fs";
import path from "node:path";

const ROOT=process.cwd();
const OUT=path.join(ROOT,"player-data");
const CACHE_FILE=path.join(ROOT,"player-cache.json");
const LEAGUES={
  nba:{path:"basketball/nba",sk:"basketball_nba",minG:8,days:1},
  nfl:{path:"football/nfl",sk:"americanfootball_nfl",minG:5,days:7},
  nhl:{path:"hockey/nhl",sk:"icehockey_nhl",minG:6,days:1},
  mlb:{path:"baseball/mlb",sk:"baseball_mlb",minG:5,days:1},
};
const cache=readJson(CACHE_FILE,{rosters:{},teamPools:{},playerLogs:{}});
const now=Date.now();
const generatedAt=new Date(now).toISOString();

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
function restDays(last,date){
  if(!last||!date)return null;
  const day=s=>Math.floor((new Date(s).getTime()+new Date(s).getTimezoneOffset()*60000)/864e5);
  return day(date)-day(last)-1;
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
async function fetchRoster(lg,teamId){
  const key=lg+teamId,old=cache.rosters[key];
  if(old&&now-old.t<24*60*60e3&&Array.isArray(old.ids))return new Set(old.ids);
  try{
    const data=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/teams/"+teamId+"/roster");
    const ids=flattenRoster(data.athletes)
      .filter(a=>a?.id&&!/free agent|released|waived|retired|suspended/i.test(a.status?.name||""))
      .map(a=>String(a.id));
    if(ids.length<10)return null;
    cache.rosters[key]={t:now,ids};
    return new Set(ids);
  }catch(error){console.warn("Roster lookup failed",lg,teamId,error.message);return null}
}
async function fetchTeamPool(lg,teamId){
  const key=lg+teamId,old=cache.teamPools[key];
  try{
    const schedule=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/teams/"+teamId+"/schedule");
    const completed=(schedule.events||[])
      .filter(ev=>ev.competitions?.[0]?.status?.type?.completed)
      .sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
    if(!completed.length)return {players:[],lastDate:"",lastGameId:""};
    const latest=completed[0],lastDate=String(latest.date||"");
    if(old&&old.lastGameId===String(latest.id)&&Array.isArray(old.players))
      return {players:old.players,lastDate,lastGameId:String(latest.id)};
    const summary=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/summary?event="+latest.id);
    const box=(summary.boxscore?.players||[]).find(x=>teamIdOf(x.team)===String(teamId));
    if(!box)return {players:[],lastDate,lastGameId:String(latest.id)};
    let players=[];
    if(lg==="nfl"){
      const seen=new Set();
      for(const [category,take] of [["passing",1],["rushing",3],["receiving",5]]){
        const stat=(box.statistics||[]).find(x=>x.name===category);if(!stat)continue;
        const yards=(stat.labels||[]).indexOf("YDS");
        (stat.athletes||[]).filter(a=>a.athlete?.id)
          .map(a=>({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",y:parseFloat(a.stats?.[yards])||0}))
          .sort((a,b)=>b.y-a.y).slice(0,take)
          .forEach(p=>{if(!seen.has(p.id)){seen.add(p.id);players.push(p)}});
      }
    }else if(lg==="nhl"){
      const group=name=>{
        const stat=(box.statistics||[]).find(x=>x.name===name);if(!stat)return[];
        const ti=(stat.keys||[]).indexOf("timeOnIce");
        return (stat.athletes||[]).filter(a=>a.athlete?.id)
          .map(a=>({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",toi:parseFloat(a.stats?.[ti])||0}))
          .sort((a,b)=>b.toi-a.toi);
      };
      players=[...group("forwards").slice(0,8),...group("defenses").slice(0,3)];
      const goalie=group("goalies")[0];if(goalie)players.push({...goalie,gk:1});
    }else if(lg==="mlb"){
      const stat=(box.statistics||[]).find(x=>x.type==="batting")||box.statistics?.[0]||{};
      players=(stat.athletes||[]).filter(a=>a.athlete?.id&&a.starter&&a.batOrder>0)
        .sort((a,b)=>a.batOrder-b.batOrder).slice(0,9)
        .map(a=>({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||""}));
    }else{
      const stat=box.statistics?.[0]||{},minutes=(stat.labels||[]).indexOf("MIN");
      players=(stat.athletes||[]).filter(a=>a.athlete?.id)
        .map(a=>({id:String(a.athlete.id),n:a.athlete.displayName,j:a.athlete.jersey||"",min:+(a.stats?.[minutes])||0}))
        .sort((a,b)=>b.min-a.min).slice(0,10);
    }
    cache.teamPools[key]={lastGameId:String(latest.id),lastDate,players};
    return {players,lastDate,lastGameId:String(latest.id)};
  }catch(error){
    console.warn("Team pool lookup failed",lg,teamId,error.message);
    return old?{players:old.players||[],lastDate:old.lastDate||"",lastGameId:old.lastGameId||""}:{players:[],lastDate:"",lastGameId:""};
  }
}
async function fetchPlayerLog(lg,player,teamGameId){
  const key=LEAGUES[lg].sk+"|"+player.id,old=cache.playerLogs[key];
  if(old?.ok&&old.teamGameId===teamGameId&&Array.isArray(old.g))return old;
  try{
    const data=await getJSON("https://site.web.api.espn.com/apis/common/v3/sports/"+LEAGUES[lg].path+"/athletes/"+player.id+"/gamelog");
    const names=data.names||[],events=data.events||[],rows=[];
    for(const season of data.seasonTypes||[]){
      if(/pre/i.test(season.displayName||""))continue;
      for(const category of season.categories||[])for(const event of category.events||[]){
        if(!event.stats?.length)continue;
        const stats={};
        names.forEach((name,i)=>{const value=num(name,event.stats[i]);if(Number.isFinite(value))stats[name]=value});
        if(stats.minutes==null&&Number.isFinite(stats.timeOnIcePerGame))stats.minutes=stats.timeOnIcePerGame;
        if(stats.minutes===0)continue;
        const meta=events[event.eventId]||{};
        rows.push({d:meta.gameDate||"",h:meta.atVs==="@"?"a":"h",o:meta.opponent?.abbreviation||"",n:stats});
      }
    }
    rows.sort((a,b)=>b.d.localeCompare(a.d));
    const record={t:now,ok:true,teamGameId,g:rows.slice(0,20)};
    cache.playerLogs[key]=record;return record;
  }catch(error){
    console.warn("Game log lookup failed",player.n,error.message);
    return old?.ok?old:{t:now,ok:false,teamGameId,g:[]};
  }
}
async function fetchInjuries(lg){
  try{
    const data=await getJSON("https://site.api.espn.com/apis/site/v2/sports/"+LEAGUES[lg].path+"/injuries");
    const byPlayer={},byTeam={};
    for(const team of data.injuries||[])for(const item of team.injuries||[]){
      const name=item.athlete?.displayName;if(!name)continue;
      const href=item.athlete?.links?.[0]?.href||"",id=(href.match(/id\/(\d+)/)||[])[1]||"";
      byPlayer[name.toLowerCase()]={s:item.status||"",c:item.shortComment||""};
      (byTeam[team.displayName]||(byTeam[team.displayName]=[])).push({n:name,s:item.status||"",id});
    }
    return {t:now,byPlayer,byTeam};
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
  const league=LEAGUES[lg],dates=Array.from({length:league.days},(_,i)=>ymd(new Date(now+i*864e5)));
  const dayResults=await mapLimit(dates,4,date=>getJSON("https://site.api.espn.com/apis/site/v2/sports/"+league.path+"/scoreboard?dates="+date).catch(()=>({events:[]})));
  const unique=new Map();
  for(const day of dayResults)for(const event of day.events||[])unique.set(String(event.id),event);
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
async function buildLeague(lg){
  const league=LEAGUES[lg];
  const [events,injuryData,defenseData]=await Promise.all([scoreboard(lg),fetchInjuries(lg),fetchDefense(lg)]);
  const teams=[];
  for(const event of events){
    const competition=event.competitions?.[0]||{},competitors=competition.competitors||[];
    const venue=competition.venue||{};
    const tv=[...new Set((competition.broadcasts||[]).flatMap(b=>b.names||[]).concat((competition.geoBroadcasts||[]).map(b=>b.media?.shortName||"")).filter(Boolean))];
    const glines=competition.odds?.[0];
    for(const team of competitors){
      const opponent=competitors.find(other=>other!==team);if(!team.team?.id||!opponent?.team?.id)continue;
      if(glines&&(glines.details||glines.overUnder)){
        const home=competitors.find(x=>x.homeAway==="home");
        const context=lineContext(event,team.team.abbreviation);
        if(home){} // Both team rows get the same raw event line, converted below per team.
        // Keep raw event details; the browser's lineFor() handles team-specific spreads.
      }
      teams.push({
        prob:team.probables?.[0]?.athlete?.id?{id:String(team.probables[0].athlete.id),n:team.probables[0].athlete.displayName||team.probables[0].athlete.fullName||"",j:team.probables[0].athlete.jersey||""}:null,
        id:String(team.team.id),oid:String(opponent.team.id),name:team.team.displayName||"",ab:team.team.abbreviation||"",
        opp:opponent.team.abbreviation||"",ha:team.homeAway,time:event.date,live:event.status?.type?.state==="in",
        eid:String(event.id),...lineContext(event,team.team.abbreviation),
        tv,ven:{c:venue.address?.city||"",s:venue.address?.state||"",in:venue.indoor===true,n:venue.fullName||""}
      });
    }
  }
  const uniqueTeams=[...new Map(teams.map(team=>[team.id,team])).values()];
  const pools=await mapLimit(uniqueTeams,6,async team=>{
    const [pool,roster]=await Promise.all([fetchTeamPool(lg,team.id),fetchRoster(lg,team.id)]);
    let players=pool.players||[];
    if(roster)players=players.filter(player=>roster.has(String(player.id)));
    if(team.prob&&(lg==="mlb"||lg==="nhl")){
      if(lg==="nhl")players=players.filter(player=>!player.gk);
      if(!players.some(player=>String(player.id)===team.prob.id))players.push({...team.prob,gk:1});
    }
    return {team,pool,players};
  });
  const rest={};
  for(const row of pools){
    rest[lg+row.team.id]=row.pool.lastDate||"";
  }
  for(const team of teams){
    team.rest=restDays(rest[lg+team.id],team.time);
    team.oRest=restDays(rest[lg+team.oid],team.time);
    team.outs=[];
  }
  const byPlayer=injuryData?.byPlayer||{};
  const roster=[];
  for(const row of pools)for(const player of row.players){
    if(/out|injured reserve/i.test(byPlayer[player.n.toLowerCase()]?.s||""))continue;
    roster.push({...player,t:row.team,teamGameId:row.pool.lastGameId||""});
  }
  const logs=await mapLimit(roster,8,async player=>{
    if(!player.teamGameId)return null;
    return fetchPlayerLog(lg,player,player.teamGameId);
  });
  const TP=[];
  roster.forEach((player,i)=>{
    const log=logs[i];if(log?.ok&&log.g.length>=5){
      const item={id:String(player.id),n:player.n,j:player.j||"",g:log.g,t:player.t};
      if(player.pos)item.pos=player.pos;
      if(player.gk)item.gk=player.gk;
      TP.push(item);
    }
  });
  // Add meaningful injured teammates from logs already present in the persistent cache.
  if(injuryData&&lg!=="mlb"){
    for(const team of teams){
      const reported=(injuryData.byTeam[team.name]||[]).filter(item=>/^out/i.test(item.s)&&item.id).slice(0,4);
      for(const injured of reported){
        const log=cache.playerLogs[league.sk+"|"+injured.id];if(!log?.ok||log.g.length<3)continue;
        const minutes=mean(log.g.slice(0,10).map(game=>game.n.minutes).filter(Number.isFinite));
        if(lg==="nba"&&!(minutes>=22))continue;
        if(lg==="nhl"&&!(minutes>=15))continue;
        team.outs.push({n:injured.n,dates:log.g.map(game=>game.d),since:log.g[log.g.length-1]?.d||"",mins:minutes||0});
      }
      team.outs.sort((a,b)=>b.mins-a.mins);
    }
  }
  const list=roster.map(({teamGameId,...player})=>{const copy={...player};delete copy.t;return copy});
  return {
    version:1,league:lg,generatedAt,status:TP.length+" players in "+events.length+" games · precomputed on the data server",
    t:now,TP,teams,list,INJ:injuryData,DEF:defenseData,REST:rest,GLINES:Object.fromEntries(events.map(event=>{
      const odds=event.competitions?.[0]?.odds?.[0];
      return [String(event.id),odds?{d:odds.details||"",ou:+odds.overUnder||null,t:now}:null];
    }).filter(entry=>entry[1]))
  };
}
for(const lg of Object.keys(LEAGUES)){
  console.log("Building",lg);
  const output=await buildLeague(lg);
  const file=path.join(OUT,lg+".json");
  writeJson(file,output);
  console.log(lg+": "+output.TP.length+" players / "+output.teams.length+" team rows");
}
writeJson(CACHE_FILE,cache);
console.log("Saved player datasets. ESPN cache entries:",Object.keys(cache.playerLogs).length);
