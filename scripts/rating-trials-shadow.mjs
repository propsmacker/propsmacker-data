// Quiet tracking (Dec 26, 2026): two NBA rating changes being tried. Shadow only: never shown on the site, never changes a rating.
//
// 1. TONED-DOWN SIMS: let the simulator move Hard Rock's fair price by 25% of the gap instead of 35%. Same picks and sides,
//    but fewer clear the Strong and Good bars. Replay, Strong+Good, best pick per player: Dec 3-16 223-173 -> 124-93,
//    Dec 17-25 (unseen) 146-134 (-14.6u) -> 75-68 (-5.8u). Its chances were closer to real results on the unseen days.
// 2. TRADED PLAYERS: leave out games with the old team once he has 4+ with the new one. Replay: his props went 33-34 as posted
//    and 40-27 with the fix, but that was only 5 players.
// Forward tracking starts Dec 26. Rating, line, price and player data are the ones P$ had when it first posted each pick.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {original,shownRating,unitResult,verifiedResult} from "./grade-picks.mjs";
import {inputsFor} from "./sim-replay.mjs";

export const POLICY="rating-trials-shadow-v1",START="2026-12-26",TRUST_NOW=.35,TRUST_TRIAL=.25;
export const ENGINE_URL="https://propsmacker.netlify.app/sim-engine.js"; // the same public file every phone loads
const RANK={Lean:0,Good:1,Strong:2},H=36e5,DAY=864e5;
const nba=p=>p?.lg==="nba"&&["over","under"].includes(p.dir)&&p.features?.researchOnly!==true&&!!p.first;
const settled=r=>!!r&&verifiedResult(r)&&["W","L"].includes(r.r);

// ---- 1. toned-down sims ----
// Rating with the smaller trust. It can only stay the same or drop: the edge shrinks by 25/35 and nothing else changes.
export function toned(p){
  const f=original(p),now=shownRating(p,f);
  if(!(RANK[now]>0)||!Number.isFinite(f.prob)||!Number.isFinite(f.edge))return now;
  const fair=f.prob-f.edge,edge=f.edge*TRUST_TRIAL/TRUST_NOW,prob=fair+edge,a=Number(f.price),pays=a<0?1+100/-a:1+a/100;
  const next=edge<.02||prob*pays-1<=0||prob<.52?"Lean":prob>=.55?"Strong":"Good";
  return RANK[next]<RANK[now]?next:now;
}
const blank=()=>({won:0,lost:0,units:0});
const put=(b,won,u)=>{b[won?"won":"lost"]++;b.units+=u??0};
const tidy=o=>Object.fromEntries(Object.entries(o).map(([k,b])=>[k,{won:b.won,lost:b.lost,hitRate:b.won+b.lost?Math.round(1e3*b.won/(b.won+b.lost))/10:null,units:Math.round(b.units*10)/10}]));
// One pick per player per day (his best one), so one bad night can't count as five losses.
export function tonedRecord(pairs){
  const rec={strongNow:blank(),strongTrial:blank(),goodNow:blank(),goodTrial:blank(),strongGoodNow:blank(),strongGoodTrial:blank()};
  for(const [which,rate] of [["Now",p=>shownRating(p,original(p))],["Trial",toned]]){
    const best=new Map();
    for(const [day,p,res] of pairs){
      if(!nba(p)||!settled(res))continue;
      const r=rate(p),f=original(p);if(!(RANK[r]>0))continue;
      const k=day+"|"+p.pid,s=RANK[r]*1000+(f.ai||0)+(f.edge||0);
      if(!best.has(k)||s>best.get(k).s)best.set(k,{s,r,won:res.r==="W",u:unitResult(f.price,res.r)});
    }
    for(const b of best.values()){put(rec[b.r.toLowerCase()+which],b.won,b.u);put(rec["strongGood"+which],b.won,b.u)}
  }
  return tidy(rec);
}

// ---- 2. traded players ----
// His games with the new team only, or null if he wasn't traded (or there isn't enough to go on).
// A game missing from his team's own finals, back as far as that list goes, was played for someone else.
export function newTeamGames(player,history,start){
  const own=history?.[String(player?.t?.id)]?.games||[];if(!own.length)return null;
  // Match the opponent too: games he played against his new team are on its list, but he was on the other side.
  const id=g=>g.eid+"|"+g.o,eids=new Set(own.map(id)),from=Math.min(...own.map(g=>Date.parse(g.d)));
  const g=(player.g||[]).filter(x=>Date.parse(x.d)<start-3*H).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d));
  const elsewhere=x=>Date.parse(x.d)>=from-H&&!eids.has(id(x)),cut=g.findIndex(elsewhere);
  if(cut<4)return null; // not traded, too few new-team games, or his latest final just isn't posted yet
  const older=g.slice(cut).filter(x=>Date.parse(x.d)>=from-H);
  return older.length>=3&&older.every(elsewhere)?{games:g.slice(0,cut),dropped:g.length-cut}:null;
}
export function tradeFlag(p,player,history,engine){
  const fresh=newTeamGames(player,history,Date.parse(p.time));if(!fresh)return null;
  const a=inputsFor(p,player),b=inputsFor(p,{...player,g:fresh.games}),before=engine.simulate(a.sim),after=engine.simulate(b.sim);
  if(!before||!after)return null;
  const share=s=>{const c=engine.count(s,b.grade.line);return Math.round(1e3*c.over/Math.max(1,c.over+c.under))/1e3};
  const o=engine.gradeSide({sim:after,...b.grade,side:"over"}),u=engine.gradeSide({sim:after,...b.grade,side:"under"});if(!o||!u)return null;
  return{n:p.n,team:p.team,k:p.k,side:p.dir,newSide:o.edge>=u.edge?"over":"under",over:share(before),overNewTeam:share(after),newTeamGames:fresh.games.length,oldGamesDropped:fresh.dropped};
}
export function tradeRecord(pairs,flags){
  const rec={asPosted:blank(),withFix:blank()},players=new Set();let sideChanged=0;
  for(const [,p,res,key] of pairs){
    const f=flags[key];if(!f||!nba(p)||!settled(res))continue;
    const o=original(p),won=res.r==="W",flip=f.newSide!==p.dir,price=flip?(f.newSide==="over"?p.first.overOdds:p.first.underOdds):o.price;
    players.add(p.pid);sideChanged+=flip;
    put(rec.asPosted,won,unitResult(o.price,res.r));put(rec.withFix,flip?!won:won,unitResult(price,(flip?!won:won)?"W":"L"));
  }
  return{...tidy(rec),players:players.size,sideChanged};
}

// ---- files ----
const json=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch{return d}};
export function loadPairs(dir,from){
  const out=[];
  for(const f of fs.readdirSync(path.join(dir,"picks-log")).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)&&f.slice(0,10)>=from).sort()){
    const res=json(path.join(dir,"picks-results",f),{}).results||{};
    for(const [k,p] of Object.entries(json(path.join(dir,"picks-log",f),{}).picks||{}))out.push([f.slice(0,10),p,res[k],k]);
  }
  return out;
}
// Player data exactly as it was when the pick was posted, from this repo's history.
export function snapshots(dir){
  const git=a=>execFileSync("git",["-C",dir,...a],{encoding:"utf8",maxBuffer:1<<28}),cache=new Map();
  const list=git(["log","--format=%H %cI","HEAD","--","player-data/nba.json"]).trim().split("\n").filter(Boolean).map(l=>{const [h,t]=l.split(" ");return{h,t:Date.parse(t)}}).sort((a,b)=>a.t-b.t);
  return at=>{
    const c=list.filter(x=>x.t<=at).at(-1);if(!c)return null;
    if(!cache.has(c.h)){if(cache.size>5)cache.delete(cache.keys().next().value);const d=JSON.parse(git(["show",c.h+":player-data/nba.json"]));cache.set(c.h,{players:new Map((d.TP||[]).map(p=>[String(p.id),p])),history:d.gameHistory||{}})}
    return cache.get(c.h);
  };
}
async function loadEngine(){
  let file=process.env.SIM_ENGINE;
  if(!file){const r=await fetch(ENGINE_URL,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("sim engine "+r.status);
    file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"sim-")),"sim-engine.cjs");fs.writeFileSync(file,await r.text())}
  const e=createRequire(import.meta.url)(path.resolve(file));if(typeof e?.simulate!=="function")throw Error("sim engine not readable");
  return e;
}
export async function run({dir=process.cwd(),now=Date.now(),engine,snap}={}){
  const out=path.join(dir,"brain/rating-trials-shadow.json"),prev=json(out,{}),pairs=loadPairs(dir,"2026-12-17");
  const flags={...(prev.trades?.flags||{})},checked=prev.trades?.checkedThrough||START;let status="ok",missing=0;
  const live=pairs.filter(([d])=>d>=START);
  // Once a game has started its pick is final: flag it then, and never redo it.
  const todo=live.filter(([d,p,,k])=>d>=checked&&nba(p)&&!flags[k]&&Date.parse(p.time)<=now);
  try{
    if(todo.length){engine||=await loadEngine();snap||=snapshots(dir);
      for(const [,p,,k] of todo){const s=snap(Date.parse(p.first.at)),pl=s?.players.get(String(p.pid));if(!pl){missing++;continue}const f=tradeFlag(p,pl,s.history,engine);if(f)flags[k]=f}}
  }catch(e){status="retry next run: "+e.message}
  const report={version:1,policy:POLICY,mode:"shadow_only",updated:new Date(now).toISOString(),startedOn:START,
    note:"Two NBA rating changes on trial, not live. Judge them on tracked, not background. tonedSims: best pick per player per day; Now = today's rules, Trial = simulator trusted 25% instead of 35%. trades: every graded prop of a player with 4+ games since a trade; withFix ignores his old-team games and may take the other side.",
    tonedSims:{tracked:tonedRecord(live),background:{"Dec 17-25":tonedRecord(pairs.filter(([d])=>d<START))}},
    trades:{status,noPlayerData:missing,tracked:tradeRecord(live,flags),checkedThrough:status==="ok"?new Date(Math.max(Date.parse(START),now-2*DAY)).toISOString().slice(0,10):checked,flags}};
  fs.writeFileSync(out,JSON.stringify(report,null,1)+"\n");
  console.log("Toned-down sims since "+START+":",JSON.stringify(report.tonedSims.tracked));
  console.log("Traded players since "+START+":",status,JSON.stringify(report.trades.tracked),"| flagged",Object.keys(flags).length,"| no player data",missing);
  return report;
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run().catch(e=>{console.error(e);process.exit(1)});
