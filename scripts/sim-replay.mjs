// Simulator replay: check a simulator change against every graded pick BEFORE it goes live.
//
// For each graded pick since MODEL_START it rebuilds the simulator's exact inputs from the
// player data P$ had at the moment it first logged the pick (from this repo's git history),
// replays the simulator, and scores the result against what actually happened.
//
//   node scripts/sim-replay.mjs --baseline ../propsmacker/sim-engine.js
//   node scripts/sim-replay.mjs --baseline old/sim-engine.js --candidate new/sim-engine.js [--holdout-days 4] [--runs 10000] [--json out.json]
//
// --baseline / --candidate: copies of the site's sim-engine.js (the site repo is private, so pass a path).
// The last --holdout-days game days are reported separately: judge a change there, not on days it was tuned on.
// Needs real git history (fetch with --depth=1000 or more); picks with no earlier player-data commit are skipped.
//
// Each pick is scored twice: as the simulator rated it, and after the checks the live site runs next (trap cut, line-move
// drop, tough-matchup drop, blowout hold, teammate-out regrade and pull, one Strong per player). Those checks replay what
// was logged when the pick was first posted, so a check only applies from the day it went live. The regrade is re-simulated
// and needs the site's teammate-guard.js (--guard path; default: next to the engine). Judge a change on "after live checks".
// Read-only: no network calls, nothing written unless --json is given.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {tval,verifiedResult,MODEL_START} from "./grade-picks.mjs";

const require=createRequire(import.meta.url);
const LEAGUES=["nba","nfl","nhl"];
const MAX_MIN={nba:48,nfl:100,nhl:60};

// Latest snapshot at or before `at` (list sorted by time). Exported for tests.
export function asOf(list,at){let c=null;for(const x of list){if(x.t<=at)c=x;else break}return c}

// The simulator's inputs for one pick, exactly as the site builds them (index.html simFor).
export function inputsFor(p,player){
  const start=Date.parse(p.time),dd=p.dir==="dd",sign=p.dir==="under"?-1:1;
  const games=(player?.g||[]).filter(g=>Date.parse(g.d)<start-3*36e5)
    .map(g=>({v:tval(g,p.k),m:p.lg==="nfl"?+g.n.snaps:+g.n.minutes})).filter(q=>Number.isFinite(q.v));
  return{
    sim:{games,contextAdjustment:Math.round(((p.features?.contextAdjustment)||0)*sign*10)/10,injured:!!p.features?.injured,doubleDouble:dd,maxMinutes:MAX_MIN[p.lg]||48,seed:p.lg+"|"+(player.id||player.n)+"|"+p.k},
    grade:{line:p.first?.line??p.line,side:dd?"over":p.dir,overOdds:p.first?.overOdds,underOdds:p.first?.underOdds,doubleDouble:dd,
      sampleSize:(p.features?.trendValues||[]).length,trap:Array.isArray(p.features?.trap)?p.features.trap.length>0:!!p.features?.trap,
      injured:!!p.features?.injured,hasBook:p.features?.hasBook!==false,weatherRisk:p.features?.weatherRisk||"none",league:p.lg,market:p.k,
      recent:(p.features?.trendValues||[]).slice(0,10)}
  };
}

// ---- the live checks after the simulator (index.html buildPicks) ----
const label=ai=>ai>=80?"Strong":ai>=65?"Good":"Lean"; // same cuts as RT on the site
const drop=ai=>ai>=80?79:ai>=65?64:ai;                // same as dropTier in sim-engine.js
// grade: the simulator's grade. regraded: the same grade re-simulated without the missing teammate (or null).
export function liveChecks(p,grade,regraded=null,settle=null){
  const f=p.first||{},codes=Array.isArray(p.features?.trap)?p.features.trap:[];
  let ai=codes.length?Math.max(1,grade.ai-(codes.length>=2?15:8)):grade.ai;
  const moved=f.marketMove?.dir==="against",blowout=!!f.blowoutHold;
  if(moved)ai=drop(ai);
  if(f.positionDefense)ai=drop(ai);
  if(blowout)ai=Math.min(ai,64);
  if(regraded){const s=settle(ai,regraded,grade.edge).ai;ai=codes.length||moved||blowout?Math.min(s,Math.max(ai,1)):s;}
  const g=regraded||grade;
  return{...g,ai,rating:label(ai),pulled:f.teammateGuard?.pull===true};
}
// One Strong per player per game: his other markets posted at the same time top out at Good.
export function oneStrong(rows){
  const seen=new Set();
  for(const x of [...rows].sort((a,b)=>(b.final?.ai??0)-(a.final?.ai??0))){
    if(x.final?.rating!=="Strong")continue;
    if(seen.has(x.group))x.final={...x.final,ai:79,rating:"Good"};else seen.add(x.group);
  }
  return rows;
}

const LL=(p,y)=>{p=Math.min(Math.max(p,1e-4),1-1e-4);return -(y*Math.log(p)+(1-y)*Math.log(1-p))};
// Scores one engine's replays: probability accuracy, raw simulator calibration and tier hit rates.
export function summarize(results){
  const s={n:0,logLoss:0,marketLogLoss:0,rawLogLoss:0,tiers:{Strong:{W:0,L:0},Good:{W:0,L:0},Lean:{W:0,L:0}},calibration:{}};
  for(const x of results){
    if(!x.grade||!Number.isFinite(x.fair))continue;
    s.n++;s.logLoss+=LL(x.grade.prob,x.win);s.marketLogLoss+=LL(x.fair,x.win);s.rawLogLoss+=LL(x.grade.simProb,x.win);
    const t=s.tiers[x.grade.rating];if(t)t[x.win?"W":"L"]++;
    const b=Math.min(.9,Math.floor(x.grade.simProb*20)/20).toFixed(2);const c=s.calibration[b]||={said:0,W:0,n:0};c.said+=x.grade.simProb;c.W+=x.win;c.n++;
  }
  if(s.n){s.logLoss/=s.n;s.marketLogLoss/=s.n;s.rawLogLoss/=s.n;}
  for(const t of Object.values(s.tiers)){const n=t.W+t.L;t.hitRate=n?t.W/n:null;}
  for(const c of Object.values(s.calibration)){c.said/=c.n;c.hit=c.W/c.n;}
  return s;
}

function args(argv){
  const o={holdoutDays:4,runs:10000};
  for(let i=0;i<argv.length;i++){const a=argv[i],v=argv[i+1];
    if(a==="--baseline")o.baseline=v,i++;else if(a==="--candidate")o.candidate=v,i++;else if(a==="--guard")o.guard=v,i++;else if(a==="--holdout-days")o.holdoutDays=+v,i++;
    else if(a==="--runs")o.runs=+v,i++;else if(a==="--json")o.json=v,i++;else if(a==="--root")o.root=v,i++;else throw Error("Unknown option "+a);}
  if(!o.baseline)throw Error("Pass --baseline path/to/sim-engine.js (and optionally --candidate)");
  return o;
}

export function replay({root=process.cwd(),engines,runs=10000,settle=null}){
  const git=a=>execFileSync("git",["-C",root,...a],{encoding:"utf8",maxBuffer:1<<28});
  const commits={};
  for(const lg of LEAGUES)commits[lg]=git(["log","--format=%H %cI","HEAD","--","player-data/"+lg+".json"]).trim().split("\n").filter(Boolean)
    .map(l=>{const [h,t]=l.split(" ");return{h,t:Date.parse(t)}}).sort((a,b)=>a.t-b.t);
  const cache=new Map();
  const snapshot=(lg,at)=>{const c=asOf(commits[lg],at);if(!c)return null;const key=lg+c.h;
    if(!cache.has(key)){if(cache.size>6)cache.delete(cache.keys().next().value);
      cache.set(key,new Map((JSON.parse(git(["show",c.h+":player-data/"+lg+".json"])).TP||[]).map(p=>[String(p.id),p])));}
    return cache.get(key);};
  const out=Object.fromEntries(Object.keys(engines).map(k=>[k,[]]));let skipped=0,reproduced=0,checked=0,noGuard=0;
  const days=fs.readdirSync(path.join(root,"picks-log")).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)&&f.slice(0,10)>=MODEL_START).sort();
  for(const f of days){
    const rf=path.join(root,"picks-results",f);if(!fs.existsSync(rf))continue;
    const log=JSON.parse(fs.readFileSync(path.join(root,"picks-log",f),"utf8")).picks||{},res=JSON.parse(fs.readFileSync(rf,"utf8")).results||{};
    const items=Object.entries(log).filter(([,p])=>p.first?.at&&LEAGUES.includes(p.lg)).sort((a,b)=>Date.parse(a[1].first.at)-Date.parse(b[1].first.at));
    for(const [k,p] of items){
      const r=res[k];if(!r||!verifiedResult(r)||!["W","L"].includes(r.r)||p.features?.researchOnly===true)continue;
      const player=snapshot(p.lg,Date.parse(p.first.at))?.get(String(p.pid));if(!player){skipped++;continue;}
      const inp=inputsFor(p,player);
      for(const [name,E] of Object.entries(engines)){
        const sim=E.simulate({...inp.sim,runs});if(!sim){if(name==="baseline")skipped++;continue;}
        const grade=E.gradeSide({sim,...inp.grade});
        if(name==="baseline"&&Number.isFinite(p.simHits)&&runs===E.RUNS&&p.ratingPolicy){checked++;if(grade&&Math.abs(grade.hits/grade.runs-p.simHits/1e4)<=.015)reproduced++;}
        // The regrade scales his stats the way simFor does (mult), under the same seed.
        const mult=p.first.teammateRegrade?.mult;let final=null;
        if(grade){
          let again=null;
          if(Number.isFinite(mult)){
            if(settle){const s2=E.simulate({...inp.sim,games:inp.sim.games.map(q=>({...q,v:q.v*mult})),runs});again=s2?E.gradeSide({sim:s2,...inp.grade}):null;}
            else if(name==="baseline")noGuard++;
          }
          final=liveChecks(p,grade,again,settle);
        }
        out[name].push({day:f.slice(0,10),key:k,lg:p.lg,win:r.r==="W"?1:0,fair:p.fair,grade,final,group:[f,p.pid,p.eid,p.first.at].join("|"),logged:p.ratingPolicy?p.first.rating??null:null});
      }
    }
  }
  for(const rows of Object.values(out))oneStrong(rows);
  const live=out.baseline.filter(x=>x.logged&&x.final),same=live.filter(x=>x.final.rating===x.logged).length;
  return{results:out,skipped,reproduced,checked,ratingsMatched:same,ratingsChecked:live.length,noGuard};
}

function line(label,s){
  const t=x=>x.hitRate==null?"-":`${x.W}-${x.L} ${(100*x.hitRate).toFixed(1)}%`;
  return `${label.padEnd(26)} n=${String(s.n).padStart(5)}  log loss ${s.logLoss.toFixed(4)} (Hard Rock alone ${s.marketLogLoss.toFixed(4)}, raw sim ${s.rawLogLoss.toFixed(4)})  Strong ${t(s.tiers.Strong)} | Good ${t(s.tiers.Good)} | Lean ${t(s.tiers.Lean)}`;
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname)){
  const o=args(process.argv.slice(2)),root=path.resolve(o.root||process.cwd());
  const engines={baseline:require(path.resolve(o.baseline))};if(o.candidate)engines.candidate=require(path.resolve(o.candidate));
  const guard=path.resolve(o.guard||path.join(path.dirname(path.resolve(o.baseline)),"teammate-guard.js"));
  if(o.guard&&!fs.existsSync(guard))throw Error("No teammate-guard.js at "+guard);
  const settle=fs.existsSync(guard)?require(guard).settle:null;
  const {results,skipped,reproduced,checked,ratingsMatched,ratingsChecked,noGuard}=replay({root,engines,runs:o.runs,settle});
  const allDays=[...new Set(results.baseline.map(x=>x.day))].sort(),cut=allDays[Math.max(0,allDays.length-o.holdoutDays)];
  const report={modelStart:MODEL_START,holdoutFrom:cut,skipped,baselineReproducesLog:checked?`${reproduced}/${checked}`:"not checked (use --runs 10000)",liveChecksReproduceLog:`${ratingsMatched}/${ratingsChecked}`,engines:{}};
  console.log(`Replayed ${results.baseline.length} graded picks since ${MODEL_START} (${skipped} skipped: no earlier player data).`);
  console.log(`Baseline reproduces the logged simulations: ${report.baselineReproducesLog} (within 1.5 pts; picks since the current rating policy).`);
  console.log(`Baseline plus live checks reproduces the logged Strong/Good/Lean: ${report.liveChecksReproduceLog}.`);
  if(noGuard)console.log(`WARNING: teammate-guard.js not found, so ${noGuard} teammate-out regrades were skipped. Pass --guard path/to/teammate-guard.js.`);
  for(const [name,res] of Object.entries(results)){
    const all=summarize(res),earlier=summarize(res.filter(x=>x.day<cut)),holdout=summarize(res.filter(x=>x.day>=cut));
    const after=q=>summarize(q.filter(x=>x.final&&!x.final.pulled).map(x=>({...x,grade:x.final})));
    const live={all:after(res),earlier:after(res.filter(x=>x.day<cut)),holdout:after(res.filter(x=>x.day>=cut))};
    report.engines[name]={all,earlier,holdout,afterLiveChecks:live};
    console.log(`\n== ${name}`);console.log(line("earlier days (tuning)",earlier));console.log(line(`last ${o.holdoutDays} days from ${cut}`,holdout));console.log(line("all days",all));
    console.log("  after live checks:");console.log(line("earlier days (tuning)",live.earlier));console.log(line(`last ${o.holdoutDays} days from ${cut}`,live.holdout));console.log(line("all days",live.all));
    console.log("   raw sim said -> hit: "+Object.entries(all.calibration).sort().filter(([,c])=>c.n>=30).map(([,c])=>`${Math.round(100*c.said)}%->${Math.round(100*c.hit)}% (${c.n})`).join("  "));
  }
  if(engines.candidate){const a=report.engines.baseline.afterLiveChecks.holdout,b=report.engines.candidate.afterLiveChecks.holdout;
    console.log(`\nOn the held-out days, after live checks, the candidate's log loss is ${b.logLoss<a.logLoss?"BETTER":"NOT better"} (${(b.logLoss-a.logLoss).toFixed(4)}; lower is better).`);
    console.log("Ship only if it is better on held-out days AND Strong/Good still beat Lean by more than normal ups and downs (about 5 pts per 100 picks).");}
  if(o.json)fs.writeFileSync(o.json,JSON.stringify(report,null,1));
}
