// Backtest: do team tendencies / defense by position predict player stats better than recent averages?
// Honest by construction: every factor is built only from games before the game being predicted.
// Run: node scripts/team-tendencies-backtest.mjs  (downloads this season's nflverse weekly stats; NBA uses player-cache.json)
import fs from "node:fs";
import {parseCSV,nflSeason} from "./nfl-snaps.mjs";
import {buildNFL,buildNBA,nflAb,NFL_POS_STATS,NBA_STATS} from "./team-tendencies.mjs";
const BASE="https://github.com/nflverse/nflverse-data/releases/download",S=nflSeason(new Date().toISOString());
const get=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(u+" "+r.status);return r.text()};
const team=parseCSV(await get(BASE+"/stats_team/stats_team_week_"+S+".csv")),player=parseCSV(await get(BASE+"/stats_player/stats_player_week_"+S+".csv"));
const cache=JSON.parse(fs.readFileSync("player-cache.json","utf8"));
console.log("NFL");

const n=x=>Number(x)||0;
const byP={};for(const r of player)if(NFL_POS_STATS[r.position_group])(byP[r.player_id]||=[]).push(r);
for(const k in byP)byP[k].sort((a,b)=>n(a.week)-n(b.week));
const builds={};for(let w=5;w<=13;w++)builds[w]=buildNFL(team,player,{beforeWeek:w});
const rows=[];
for(const games of Object.values(byP))for(let i=0;i<games.length;i++){
  const g=games[i],w=n(g.week);if(w<5)continue;
  const prev=games.slice(Math.max(0,i-6),i);if(prev.length<3)continue;
  const B=builds[w],opp=nflAb(g.opponent_team),T=B.teams[opp];if(!T)continue;
  for(const [k,col] of Object.entries(NFL_POS_STATS[g.position_group])){
    const base=prev.reduce((s,x)=>s+n(x[col]),0)/prev.length;if(base<(k.includes("Yards")?15:2))continue;
    const pos=T.def.vs?.[g.position_group]?.[k]?.factor??1;
    const passy=/passing|receiv|recep|completions/i.test(k);
    const funnel=passy?T.def.passFunnel:(2-T.def.passFunnel);
    const vol=T.def.playsFacedFactor;
    // overall defense vs this stat across all position groups (what the site already uses)
    let tot=0,lg=0;for(const pg2 of Object.keys(NFL_POS_STATS)){const v=T.def.vs?.[pg2]?.[k];if(v){tot+=v.perGame;lg+=v.perGame/v.factor}}
    const overall=lg?tot/lg:1;
    const me=B.teams[nflAb(g.team)]?.off,own=me&&me.passRate&&me.passRate4?(passy?me.passRate4/me.passRate:(1-me.passRate4)/(1-me.passRate)):1;
    rows.push({k,pg:g.position_group,base,actual:n(g[col]),pos,funnel,vol,overall,own,rel:pos/overall});
  }
}
const mae=(f)=>rows.reduce((s,r)=>s+Math.abs(r.actual-r.base*f(r)),0)/rows.length;
const b0=mae(()=>1);
console.log("player-games tested:",rows.length,"(weeks 5-13)");
console.log("baseline error (avg of last games):",b0.toFixed(3));
for(const [name,f] of [["overall defense (current)",r=>r.overall],["position beyond overall",r=>r.rel],["own team pass-rate shift",r=>r.own],["position defense",r=>r.pos],["pass/run funnel",r=>r.funnel],["opponent plays faced",r=>r.vol],["position x funnel x plays",r=>r.pos*r.funnel*r.vol]])
 for(const w of [.25,.5,.75,1]){const m=mae(r=>Math.pow(f(r),w));console.log(name.padEnd(28),"weight",w,"error",m.toFixed(3),"change",((m/b0-1)*100).toFixed(2)+"%")}
// Directional: does the factor tell you over/under his own average?
for(const [name,f] of [["overall defense (current)",r=>r.overall],["position defense",r=>r.pos],["position beyond overall",r=>r.rel],["own team pass-rate shift",r=>r.own],["all combined",r=>r.pos*r.funnel*r.vol]]){
 const up=rows.filter(r=>f(r)>=1.08),dn=rows.filter(r=>f(r)<=.92);
 const o=a=>(a.filter(r=>r.actual>r.base).length/a.length*100).toFixed(1)+"% over his average (n="+a.length+")";
 console.log(name,"| soft matchups:",o(up),"| tough matchups:",o(dn),"| all:",o(rows));
}


const pos={};for(const [k,r] of Object.entries(cache.rosters||{}))if(k.startsWith("nba"))for(const p of r.ppl||[])if(p.pos)pos[String(p.id)]=p.pos;
const logs=Object.entries(cache.playerLogs).filter(([k,v])=>k.startsWith("basketball_nba|")&&v?.ok).map(([k,v])=>{const id=k.split("|")[1];return{id,pos:pos[id],g:v.g}}).filter(l=>l.pos);
const allLogs=logs.map(l=>({...l,pos:"G"}));// pooled = overall defense
const dates=[...new Set(logs.flatMap(l=>l.g.map(g=>g.d.slice(0,10))))].sort();
const B={},O={};for(const d of dates){B[d]=buildNBA(logs,{before:d+"T00:00:00Z"});O[d]=buildNBA(allLogs,{before:d+"T00:00:00Z"})}
const rowsB=[];
for(const l of logs){const g=[...l.g].sort((a,b)=>a.d.localeCompare(b.d));
 for(let i=0;i<g.length;i++){const x=g[i],d=x.d.slice(0,10),prev=g.slice(Math.max(0,i-10),i).filter(q=>(+q.n.minutes||0)>=10);if(prev.length<5||!((+x.n.minutes||0)>=10))continue;
  const vs=B[d]?.teams[x.o]?.vs?.[l.pos],ov=O[d]?.teams[x.o]?.vs?.G;if(!vs||!ov||vs.games<5)continue;
  for(const k of NBA_STATS){const base=prev.reduce((s,q)=>s+(+q.n[k]||0),0)/prev.length;if(base<2)continue;
   rowsB.push({k,base,actual:+x.n[k]||0,pos:vs[k].factor,overall:ov[k].factor,rel:vs[k].factor/ov[k].factor})}}}
const maeB=f=>rowsB.reduce((s,r)=>s+Math.abs(r.actual-r.base*f(r)),0)/rowsB.length,b0B=maeB(()=>1);
console.log("\nNBA player-games x stats tested:",rowsB.length,"| baseline error",b0B.toFixed(3));
for(const [name,f] of [["overall defense",r=>r.overall],["position defense",r=>r.pos],["position beyond overall",r=>r.rel]])
 for(const w of [.25,.5,1]){const m=maeB(r=>Math.pow(f(r),w));console.log(name.padEnd(26),"w",w,"change",((m/b0B-1)*100).toFixed(2)+"%")}
for(const [name,f] of [["overall defense",r=>r.overall],["position defense",r=>r.pos],["position beyond overall",r=>r.rel]]){
 const up=rowsB.filter(r=>f(r)>=1.08),dn=rowsB.filter(r=>f(r)<=.92),o=a=>(a.filter(r=>r.actual>r.base).length/a.length*100).toFixed(1)+"% (n="+a.length+")";
 console.log(name.padEnd(26),"soft:",o(up),"tough:",o(dn),"all:",o(rowsB))}
