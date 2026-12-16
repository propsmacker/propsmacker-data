// Research Center data: defense vs position, built from player logs and rosters P$ already caches.
// Reads player-cache.json, writes brain/research.json. No extra ESPN calls.
import fs from "node:fs";

const SPORT={nfl:"americanfootball_nfl",nba:"basketball_nba",nhl:"icehockey_nhl"};
// How each position is measured. "top": the opponent's best player at that spot each game (RB1, WR1...).
// "avg": average of every regular at that spot (NBA starters/rotation, NHL skaters).
export const SPEC={
 nfl:{mode:"top",min:3,pos:{
  QB:{stats:["passingYards","passingTouchdowns","rushingYards"],rank:"passingYards",ok:n=>(n.passingAttempts||0)>=10},
  RB:{stats:["rushingYards","receptions","receivingYards"],rank:"rushingYards",ok:n=>(n.rushingAttempts||0)+(n.receptions||0)>=5},
  WR:{stats:["receivingYards","receptions"],rank:"receivingYards",ok:n=>(n.receivingTargets||n.receptions||0)>=2},
  TE:{stats:["receivingYards","receptions"],rank:"receivingYards",ok:n=>(n.receivingTargets||n.receptions||0)>=1}}},
 nba:{mode:"avg",min:3,map:{PG:"G",SG:"G",G:"G",SF:"F",PF:"F",F:"F",C:"C"},pos:{
  G:{stats:["points","totalRebounds","assists","threes"],rank:"points",ok:n=>(n.minutes||0)>=20},
  F:{stats:["points","totalRebounds","assists","threes"],rank:"points",ok:n=>(n.minutes||0)>=20},
  C:{stats:["points","totalRebounds","assists","threes"],rank:"points",ok:n=>(n.minutes||0)>=20}}},
 nhl:{mode:"avg",min:3,map:{C:"F",LW:"F",RW:"F",F:"F",D:"D"},pos:{
  F:{stats:["points","shotsTotal","goals","assists"],rank:"points",ok:()=>true},
  D:{stats:["points","shotsTotal"],rank:"shotsTotal",ok:()=>true}}}
};
const val=(n,k)=>k==="threes"?(n["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]??n.threePointFieldGoalsMade??n.threes??null):n[k];
// Season start: NFL from August, NBA/NHL from late September.
export function seasonStart(lg,now){const d=new Date(now),y=d.getUTCFullYear(),m=d.getUTCMonth();
 const start=lg==="nfl"?Date.UTC(m>=2?y:y-1,7,1):Date.UTC(m>=8?y:y-1,8,20);return start}
const r1=x=>Math.round(x*10)/10;

export function buildLeague(lg,cache,now=Date.now()){
 const spec=SPEC[lg],sp=SPORT[lg],pos={},start=seasonStart(lg,now);
 for(const[k,r]of Object.entries(cache.rosters||{}))if(k.startsWith(lg))for(const p of r.ppl||[])if(p.pos)pos[p.id]=p.pos;
 // rows[opp][eid][P] = list of stat lines by qualifying players at position P vs that opponent in that game
 const rows={};
 for(const[key,log]of Object.entries(cache.playerLogs||{})){
  const[s,id]=key.split("|");if(s!==sp)continue;let P=pos[id];if(!P)continue;P=spec.map?spec.map[P]:P;const ps=spec.pos[P];if(!ps)continue;
  for(const g of log.g||[]){const t=Date.parse(g.d);if(!g.o||!g.eid||!g.n||!(t>=start)||t>now)continue;if(!ps.ok(g.n))continue;
   ((rows[g.o]??={})[g.eid]??={});(rows[g.o][g.eid][P]??=new Map()).set(id,g.n)}}
 const teams={};
 for(const[opp,games]of Object.entries(rows)){
  for(const[P,ps]of Object.entries(spec.pos)){
   const per=[];
   for(const g of Object.values(games)){const lines=[...(g[P]?.values()||[])];if(!lines.length)continue;
    if(spec.mode==="top"){const best=lines.reduce((a,b)=>(val(b,ps.rank)||0)>(val(a,ps.rank)||0)?b:a);per.push(best)}
    else per.push(...lines)}
   const games_=Object.values(games).filter(g=>g[P]?.size).length;
   if(games_<spec.min)continue;
   const out={};for(const k of ps.stats){const v=per.map(n=>val(n,k)).filter(Number.isFinite);if(v.length)out[k]=v.reduce((a,b)=>a+b,0)/v.length}
   (teams[opp]??={})[P]={games:games_,samples:per.length,stats:out};
  }
 }
 // Ranks: 1 = gives up the most (softest).
 const league={};
 for(const[P,ps]of Object.entries(spec.pos))for(const k of ps.stats){
  const list=Object.entries(teams).filter(([,t])=>Number.isFinite(t[P]?.stats[k])).map(([ab,t])=>[ab,t[P].stats[k]]);
  if(list.length<8)continue;
  list.sort((a,b)=>b[1]-a[1]);(league[P]??={})[k]={avg:r1(list.reduce((a,b)=>a+b[1],0)/list.length),n:list.length};
  list.forEach(([ab,v],i)=>{teams[ab][P].stats[k]={v:r1(v),rank:i+1}});
 }
 for(const t of Object.values(teams))for(const p of Object.values(t))for(const k of Object.keys(p.stats))if(typeof p.stats[k]==="number")p.stats[k]={v:r1(p.stats[k]),rank:null};
 const out={mode:spec.mode,positions:Object.keys(spec.pos),stats:Object.fromEntries(Object.entries(spec.pos).map(([P,ps])=>[P,ps.stats])),league,teams};
 // NBA ratings use defense vs position (site: tough-matchup check), so the site needs each player's position group.
 if(lg==="nba")out.pos=Object.fromEntries(Object.entries(pos).map(([id,P])=>[id,spec.map?spec.map[P]:P]).filter(([,P])=>spec.pos[P]));
 return out;
}

if(import.meta.url===`file://${process.argv[1]}`){
 const cache=JSON.parse(fs.readFileSync("player-cache.json","utf8"));
 const out={version:1,generatedAt:new Date().toISOString(),source:"P$ cached ESPN player game logs + current rosters, this season",dvp:{}};
 for(const lg of Object.keys(SPEC)){try{out.dvp[lg]=buildLeague(lg,cache)}catch(e){console.warn("research",lg,e.message)}}
 fs.mkdirSync("brain",{recursive:true});fs.writeFileSync("brain/research.json",JSON.stringify(out));
 for(const[lg,d]of Object.entries(out.dvp))console.log(lg,Object.keys(d.teams).length,"teams",JSON.stringify(d.league).slice(0,200));
}
