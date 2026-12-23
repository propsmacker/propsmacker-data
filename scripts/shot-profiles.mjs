// NBA shot profiles from ESPN play-by-play (Dec 21, 2026). Research only: not used for picks.
// For every finished NBA game, each player's shots by zone: rim, short (paint, non-rim), mid-range, three, free throws,
// made and attempted, plus how many of his made shots were assisted. Plain ESPN requests with P$'s usual User-Agent.
import fs from "node:fs";
import {pathToFileURL} from "node:url";

export const FILE="shot-profiles/nba.json";
const UA={"User-Agent":"PropSmacker-Data/1.0"},sleep=ms=>new Promise(r=>setTimeout(r,ms));
const SEASON_START="2026-10-20";
async function getJSON(url){
  for(let a=0;a<3;a++){
    try{const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(25000)});
      if(r.status===429||r.status>=500){await sleep(1500*(a+1));continue}
      if(!r.ok)return null;return await r.json()}catch{await sleep(1000*(a+1))}
  }
  return null;
}
// Zone from ESPN's shot data: points tried, shot type, then distance (court position, or "N-foot" in the text).
const RIM=/layup|dunk|tip|alley oop|putback|finger roll/i;
export function zoneOf(p){
  const pts=Number(p.pointsAttempted)||(/free throw/i.test(p.type?.text||"")?1:0);
  if(pts===1||/free throw/i.test(p.type?.text||""))return "ft";
  if(pts===3||/three point|3-pt/i.test(p.text||""))return "three";
  let ft=null;const m=/(\d+)-foot/.exec(p.text||"");if(m)ft=+m[1];
  const c=p.coordinate;if(ft==null&&c&&c.x>=0&&c.x<=50&&c.y>=0&&c.y<=50)ft=Math.hypot(c.x-25,c.y-.5);
  if(RIM.test(p.type?.text||"")||(ft!=null&&ft<=4))return "rim";
  if(ft==null)return "short";
  return ft<14?"short":"mid";
}
// Feet from the rim for a three, from ESPN's own text ("26-foot"). Buzzer heaves (over 40 feet) don't count.
export const DEEP=28,VERSION=2;
export function threeFeet(p){const m=/(\d+)-foot/.exec(p.text||""),ft=m?+m[1]:null;return ft!=null&&ft>=20&&ft<=40?ft:null}
export function profileGame(summary){
  const players={};
  for(const p of summary?.plays||[]){
    if(!p.shootingPlay)continue;
    const id=String(p.participants?.[0]?.athlete?.id||"");if(!id)continue;
    const z=zoneOf(p),made=p.scoringPlay===true,s=players[id]||={rim:[0,0],short:[0,0],mid:[0,0],three:[0,0],ft:[0,0],ast:0};
    // Threes with a known distance: [made, tried, total feet], and the same for deep ones (28+ feet, over 4 feet behind the line up top).
    if(z==="three"){const ft=threeFeet(p);if(ft!=null){const k=s.far||=[0,0,0];k[1]++;k[2]+=ft;if(made)k[0]++;if(ft>=DEEP){const q=s.deep||=[0,0];q[1]++;if(made)q[0]++}}}
    s[z][1]++;if(made){s[z][0]++;if(z!=="ft"&&(p.participants||[]).length>1)s.ast++}
  }
  return players;
}
const ymd=d=>d.toISOString().slice(0,10).replace(/-/g,"");
export async function run({file=FILE,today=new Date()}={}){
  const out=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{version:1,events:{}};
  let added=0,checked=0;
  for(let d=new Date(SEASON_START+"T12:00:00Z");d<today;d=new Date(d.getTime()+864e5)){
    const sb=await getJSON(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${ymd(d)}`);await sleep(250);
    for(const ev of sb?.events||[]){
      const id=String(ev.id),st=ev.competitions?.[0]?.status?.type;
      if(out.events[id]?.v>=VERSION||st?.completed!==true)continue;
      const s=await getJSON(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${id}`);await sleep(300);checked++;
      if(!s?.plays?.length)continue;
      out.events[id]={date:ev.date,v:VERSION,players:profileGame(s)};added++;
    }
  }
  out.updated=new Date().toISOString();
  fs.mkdirSync("shot-profiles",{recursive:true});fs.writeFileSync(file,JSON.stringify(out)+"\n");
  console.log(`Shot profiles: ${added} new games (${checked} checked), ${Object.keys(out.events).length} games saved.`);
  return out;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)await run();
