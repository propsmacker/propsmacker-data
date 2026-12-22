// NFL key teammates out (Dec 22, 2026). Free sources: nflverse weekly rosters, injury reports and player stats (CC BY 4.0),
// plus the ESPN injury list P$ already pulls for same-day news. ESPN alone missed most of them: it drops many players once
// they go on injured reserve. Writes brain/nfl-key-outs.json; the site drops a pick a tier when one is newly out.
//   node scripts/nfl-key-outs.mjs [--root .] [--cache DIR]
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
const BASE="https://github.com/nflverse/nflverse-data/releases/download/";
export const POLICY="nfl-key-out-v1",NEW_WEEKS=3;
const ESPN={LA:"LAR",WAS:"WSH"},NFLV={LAR:"LA",WSH:"WAS"};
export const norm=s=>String(s||"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g,"").replace(/[^a-z]/g,"");
// CSV rows as objects, only the wanted columns (quoted fields and commas handled).
export function parseCsv(text,want){
  const rows=[];let f=[],cur="",q=false,head=null;
  const end=()=>{f.push(cur);cur="";if(!head)head=f.map((h,i)=>want.includes(h)?[h,i]:null).filter(Boolean);else if(f.length>1)rows.push(Object.fromEntries(head.map(([h,i])=>[h,f[i]??""])));f=[]};
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}
    else if(c==='"')q=true;else if(c===","){f.push(cur);cur=""}else if(c==="\n")end();else if(c!=="\r")cur+=c}
  if(cur||f.length)end();return rows;
}
// stats: weekly player stats. rosters: weekly roster status. reports: injury report. espn: {ESPN team abbr: [{n,s}]}.
export function keyOuts({week,stats,rosters,reports,espn={}}){
  const by=new Map(),n=x=>Number(x)||0;
  for(const r of stats){if(!["QB","RB","WR","TE","FB"].includes(r.position)||n(r.week)>=week)continue;
    const p=by.get(r.player_id)||{id:r.player_id,n:r.player_display_name,pos:r.position,g:[]};
    p.g.push({w:n(r.week),t:r.team,a:n(r.attempts),c:n(r.carries),s:n(r.target_share)});by.set(r.player_id,p)}
  // Roster status for this week, or last week's when this week's file isn't posted yet.
  const rw=Math.min(week,Math.max(0,...rosters.map(r=>n(r.week)))),res=new Map(),on=new Map();
  for(const r of rosters)if(n(r.week)===rw){on.set(r.gsis_id,r.team);if(r.status==="RES")res.set(r.gsis_id,"Injured reserve")}
  const rep=new Map();for(const r of reports)if(n(r.week)===week&&/^(Out|Doubtful)$/.test(r.report_status))rep.set(r.gsis_id,r.report_status);
  const teams={};
  for(const p of by.values()){
    p.g.sort((a,b)=>b.w-a.w);const t=on.get(p.id)||p.g[0].t,g=p.g.filter(x=>x.t===t).slice(0,8);if(g.length<2)continue;
    const avg=k=>g.reduce((s,x)=>s+x[k],0)/g.length,a=avg("a"),c=avg("c"),s=avg("s");
    if(!(a>=15||c>=8||s>=.14))continue;
    const ab=ESPN[t]||t,e=(espn[ab]||[]).find(i=>norm(i.n)===norm(p.n))?.s||"";
    const now=/^(out|doubtful|injured reserve)/i.test(e)?e:/^active/i.test(e)?"":rep.get(p.id)||res.get(p.id)||"";
    if(!now)continue;
    (teams[ab]??=[]).push({n:p.n,pos:p.pos,status:now,lastWeek:g[0].w,isNew:g[0].w>=week-NEW_WEEKS,w:a*3+c+s*40});
  }
  for(const l of Object.values(teams)){l.sort((x,y)=>y.isNew-x.isNew||y.w-x.w);l.forEach(x=>delete x.w)}
  return teams;
}
async function main(){
  const arg=k=>{const i=process.argv.indexOf(k);return i<0?null:process.argv[i+1]},root=arg("--root")||".",cache=arg("--cache");
  const d=new Date(),season=d.getUTCMonth()<2?d.getUTCFullYear()-1:d.getUTCFullYear();
  const get=async f=>{const local=cache&&path.join(cache,path.basename(f).replace("stats_player_week_","s"));if(local&&fs.existsSync(local))return fs.readFileSync(local,"utf8");
    const r=await fetch(BASE+f,{signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error(f+" "+r.status);return r.text()};
  const [stats,rosters,reports,games]=await Promise.all([get(`stats_player/stats_player_week_${season}.csv`),get(`weekly_rosters/roster_weekly_${season}.csv`),get(`injuries/injuries_${season}.csv`),get("schedules/games.csv")]);
  const day=new Date(d-5*36e5).toISOString().slice(0,10),next=parseCsv(games,["season","week","gameday"]).filter(g=>+g.season===season&&g.gameday>=day).map(g=>+g.week);
  if(!next.length){console.log("NFL key outs: no games left this season.");return}
  const week=Math.min(...next),feed=JSON.parse(fs.readFileSync(path.join(root,"player-data/nfl.json"),"utf8")),espn={};
  const abOf=new Map((feed.teams||feed.t&&[]||[]).map(t=>[t.name,t.ab]));
  for(const [name,l] of Object.entries(feed.INJ?.byTeam||{}))if(abOf.has(name))espn[abOf.get(name)]=l.map(i=>({n:i.n,s:i.s}));
  const teams=keyOuts({week,espn,stats:parseCsv(stats,["player_id","player_display_name","position","week","team","attempts","carries","target_share"]),
    rosters:parseCsv(rosters,["gsis_id","team","week","status"]),reports:parseCsv(reports,["gsis_id","week","report_status"])});
  fs.writeFileSync(path.join(root,"brain/nfl-key-outs.json"),JSON.stringify({version:1,policy:POLICY,generatedAt:new Date().toISOString(),season,week,source:"nflverse rosters, injury reports and stats (CC BY 4.0) + ESPN injuries",teams},null,1)+"\n");
  const all=Object.values(teams).flat();console.log(`NFL key outs: week ${week}, ${all.length} key players out, ${all.filter(x=>x.isNew).length} new.`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main();
