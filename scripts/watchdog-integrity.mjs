// WATCHDOG integrity check. Reads files already in this repo (no OddsPapi, ESPN or other calls)
// and finds the problems we used to discover by hand:
//   1. incorrect ratings      a pick whose Strong/Good/Lean breaks the rating rules
//   2. stale data             pick snapshots, grading or the scorecard stopped updating
//   3. player-team mismatches a pick's player/team/opponent doesn't match the current roster data
//   4. grading discrepancies  a graded result that disagrees with its own stat and line, a pick
//                             still unsettled long after its game, or scorecard integrity errors
// Usage: node scripts/watchdog-integrity.mjs [problems-file]
// Writes one plain-English line per problem to problems-file (default /tmp/integrity.txt) and
// prints a summary. Exit code is always 0; the workflow decides whether to raise an alert.
import fs from "node:fs";
import path from "node:path";
import {gradeValue,verifiedSnapResult} from "./grade-picks.mjs";

import {latestObservations,atObservation} from "./watchdog-observations.mjs";

const RATINGS=["Strong","Good","Lean"];
const LEAGUES=["nba","nfl","nhl","mlb"];
const LIMITS={snapshotHours:8,gradingHours:30,unsettledHours:36,recentResultDays:3,maxListed:8};
const read=(root,f)=>{try{return JSON.parse(fs.readFileSync(path.join(root,f),"utf8"))}catch{return null}};
const hoursSince=(iso,now)=>(now-Date.parse(iso||""))/36e5;
const who=p=>`${p.n||p.pid} ${p.label||p.k} ${p.dir} ${p.line} (${String(p.lg).toUpperCase()} ${p.team||"?"} vs ${p.opp||"?"})`;
const pct=x=>Math.round(100*x)+"%";

// ---- 1. ratings ----
// Same rules as the site's sim-engine.js rating policies: agree-v1, and nfl-trend-v1 for NFL (Dec 15, 2026:
// NFL unders research only, Strong needs trend 70%+, Good trend 60%+, no big-gap cap).
export function ratingProblems(p){
  const out=[],r=p.rating,f=p.features||{},o=p.first||{},nflTrend=p.ratingPolicy==="nfl-trend-v1";
  if(!RATINGS.includes(r))return[`${who(p)} has no valid rating ("${r}")`];
  const ai=Number(o.ai??p.ai);
  if(Number.isFinite(ai)&&!(r==="Strong"?ai>=80:r==="Good"?ai>=65&&ai<80:ai<65))out.push(`${who(p)} is rated ${r} but its score ${ai} belongs to a different tier`);
  // A teammate pull preserves the simulated tier for research. A market
  // hold caps the tier in the engine. Neither may be marked as a Top Pick.
  const pulled=f.teammateGuard?.pull===true;
  if((pulled||f.researchOnly===true)&&o.top===true)out.push(`${who(p)} is marked both held and Top Pick`);
  if(pulled&&f.researchOnly!==true)out.push(`${who(p)} has a teammate pull without the research hold`);
  if(r==="Lean")return out;
  if(f.researchOnly===true&&!pulled)out.push(`${who(p)} is rated ${r} on a research-held market (should never be above Lean)`);
  if(f.hasBook===false||f.bookLineMatches===false)out.push(`${who(p)} is rated ${r} without a matching Hard Rock line`);
  const price=Number(o.price??p.price);
  if(Number.isFinite(price)&&price>130)out.push(`${who(p)} is rated ${r} at ${price>0?"+":""}${price}, a long shot (capped at Lean)`);
  if(nflTrend&&p.dir==="under")out.push(`${who(p)} is an NFL under rated ${r} (NFL unders are research only)`);
  if(nflTrend&&r==="Good"){const n=Number(f.sampleSize),h=Number(f.hit);if(Number.isFinite(n)&&n>=5&&Number.isFinite(h)&&h/n<.6)out.push(`${who(p)} is Good but only went ${p.dir} in ${h} of ${n} recent games (NFL Good needs 60%)`);}
  if(!nflTrend&&Number.isFinite(p.fair)&&Number.isFinite(p.simHits)&&p.simHits/1e4-p.fair>.2)out.push(`${who(p)} is rated ${r} but the sims are >20 pts above Hard Rock's price (capped at Lean)`);
  if(f.weatherRisk==="high")out.push(`${who(p)} is rated ${r} despite high weather risk (capped at Lean)`);
  if(r==="Strong"){
    const n=Number(f.sampleSize),h=Number(f.hit);
    if(Number.isFinite(n)&&n>=5&&Number.isFinite(h)&&h/n<.7)out.push(`${who(p)} is Strong but only went ${p.dir} in ${h} of ${n} recent games (Strong needs 70%)`);
    if(f.injured===true)out.push(`${who(p)} is Strong while listed injured`);
    if(["moderate","unknown"].includes(f.weatherRisk))out.push(`${who(p)} is Strong despite ${f.weatherRisk} weather risk (capped at Good)`);
  }
  return out;
}

// ---- 3. rosters ----
export function rosterIndex(playerData){
  const idx={};
  for(const [lg,d] of Object.entries(playerData))if(d&&Array.isArray(d.TP))for(const x of d.TP)if(x?.id&&x.t?.ab)idx[lg+"|"+x.id]={team:x.t.ab,opp:x.t.opp,eid:String(x.t.eid??""),name:x.n};
  return idx;
}
export function rosterProblems(p,idx,loadedLeagues){
  if(!loadedLeagues.has(p.lg))return[];
  const cur=idx[p.lg+"|"+p.pid];
  if(!cur)return[`${who(p)}: player is not on any current roster in tonight's ${p.lg.toUpperCase()} data`];
  const out=[];
  if(cur.team!==p.team)out.push(`${who(p)}: pick says ${p.team} but current roster data has him on ${cur.team}`);
  else if(cur.eid&&String(p.eid)===cur.eid&&cur.opp&&cur.opp!==p.opp)out.push(`${who(p)}: opponent should be ${cur.opp}`);
  return out;
}

// ---- 4. grading ----
export function resultProblems(p,res){
  if(!res||!["W","L","P"].includes(res.r))return[];
  const line=p.first?.line??p.line;
  if(!Number.isFinite(res.v))return[`${who(p)} is graded ${res.r} with no stat value`];
  const should=gradeValue(res.v,line,p.dir);
  if(should&&should!==res.r)return[`${who(p)} is graded ${res.r} but ${res.v} vs ${line} is a ${should}`];
  if(res.verification?.participation&&res.verification.participation!=="boxscore_active"&&!verifiedSnapResult(res,p))return[`${who(p)} is graded ${res.r} but his participation is "${res.verification.participation}"`];
  return[];
}

export function audit(root,now=Date.now()){
  const problems=[],notes=[];
  const logDir=path.join(root,"picks-log"),resDir=path.join(root,"picks-results");
  const days=fs.existsSync(logDir)?fs.readdirSync(logDir).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[];
  const logs=Object.fromEntries(days.slice(-6).map(f=>[f,read(root,"picks-log/"+f)]));
  const upcoming=[];
  for(const log of Object.values(logs))for(const p of Object.values(log?.picks||{}))if(Date.parse(p.time)>now)upcoming.push(p);
  const trace=read(root,"picks-log/integration-health.json");
  const {candidates,observedAt:latestSeen,ambiguous}=latestObservations(upcoming,now,trace?.updated,LIMITS.snapshotHours);
  const observed=candidates.map(atObservation);
  if(ambiguous)problems.push(`Conflicting copies of ${ambiguous} candidate(s) at the same capture time`);
  if(upcoming.length&&!observed.length)notes.push("No recent matching capture for upcoming picks. Rating coverage unverified.");
  const rating=observed.map(p=>ratingProblems(p)).filter(errors=>errors.length);
  if(rating.length)problems.push(`Incorrect ratings on ${rating.length} upcoming pick(s) in the recorded snapshot:`,...rating.slice(0,LIMITS.maxListed).map(errors=>"  "+errors.join(" | ")));

  // 2. stale data
  const soon=upcoming.filter(p=>Date.parse(p.time)-now<12*36e5);
  if(soon.length&&now-latestSeen>LIMITS.snapshotHours*36e5)
    problems.push(`Stale picks: ${soon.length} picks start within 12h but the newest pick snapshot is ${Number.isFinite(latestSeen)?Math.round((now-latestSeen)/36e5)+"h":"missing"} old (limit ${LIMITS.snapshotHours}h)`);
  const grading=read(root,"brain/sentinel-grading.json"),record=read(root,"brain/record.json"),health=read(root,"brain/sentinel-health.json");
  if(!grading||hoursSince(grading.updated,now)>LIMITS.gradingHours)problems.push(`Stale grading: the grader last finished ${grading?Math.round(hoursSince(grading.updated,now))+"h ago":"never"} (limit ${LIMITS.gradingHours}h)`);
  if(!record||hoursSince(record.updated,now)>LIMITS.gradingHours)problems.push(`Stale scorecard: brain/record.json last rebuilt ${record?Math.round(hoursSince(record.updated,now))+"h ago":"never"}`);
  if(health?.status==="error")problems.push(`Sentinel health is in error: `+(health.checks||[]).filter(c=>c.status==="error").map(c=>c.name+" ("+c.detail+")").join("; "));

  // 3. player-team mismatches (current rosters from the prepared ESPN player data)
  const playerData=Object.fromEntries(LEAGUES.map(lg=>[lg,read(root,"player-data/"+lg+".json")]));
  const loaded=new Set(LEAGUES.filter(lg=>playerData[lg]?.TP?.length&&hoursSince(playerData[lg].generatedAt,now)<24));
  const idx=rosterIndex(playerData);
  const roster=observed.filter(p=>Date.parse(p.time)-now<36*36e5).flatMap(p=>rosterProblems(p,idx,loaded));
  if(roster.length)problems.push(`Player-team mismatches on ${roster.length} upcoming pick(s):`,...roster.slice(0,LIMITS.maxListed).map(x=>"  "+x));

  // 4. grading discrepancies
  const bad=[];
  for(const f of days.slice(-(LIMITS.recentResultDays+1))){
    const res=read(root,"picks-results/"+f)?.results||{},log=logs[f]?.picks||read(root,"picks-log/"+f)?.picks||{};
    for(const [k,r] of Object.entries(res))if(log[k])bad.push(...resultProblems(log[k],r));
  }
  if(bad.length)problems.push(`Grading discrepancies in ${bad.length} result(s):`,...bad.slice(0,LIMITS.maxListed).map(x=>"  "+x));
  const stuck=[...(grading?.unresolved||[]),...(grading?.outsideRecheckWindow||[])].filter(x=>hoursSince(x.time,now)>LIMITS.unsettledHours);
  if(stuck.length){
    const by={};for(const x of stuck)by[x.reason]=(by[x.reason]||0)+1;
    const line=`Unsettled grades: ${stuck.length} pick(s) still ungraded more than ${LIMITS.unsettledHours}h after the game (`+Object.entries(by).map(([k,v])=>v+" "+k.replace(/_/g," ")).join(", ")+")";
    // Waiting on NFL snap counts is normal for a few days; only alert when anything else is stuck.
    if(stuck.some(x=>x.reason!=="awaiting_nfl_snap_counts"))problems.push(line);else notes.push(line);
  }
  const integ=record?.integrity||{};
  const broken=Object.entries(integ).filter(([k,v])=>k!=="missingFirst"&&Number(v)>0);
  if(broken.length)problems.push("Scorecard integrity errors: "+broken.map(([k,v])=>v+" "+k).join(", "));

  // Rating order on the current rating policy (100+ decisions per tier before it counts), and the 65% target.
  const stab=read(root,"brain/stabilization.json");
  for(const policy of new Set(observed.map(p=>p.ratingPolicy).filter(Boolean))){
   const cur=stab?.byPolicy?.[policy];
   if(!cur)continue;
   const broken=Object.entries(cur.order||{}).filter(([,v])=>v==="broken").map(([k])=>k.replace(/Over/," over ").replace(/^./,c=>c.toUpperCase()));
   if(broken.length)problems.push(`Rating order broken on the current rules (${policy}): ${broken.join(", ")} (Strong ${pct(cur.strong.hitRate)} n=${cur.strong.n}, Good ${pct(cur.good.hitRate)} n=${cur.good.n}, Lean ${pct(cur.lean.hitRate)} n=${cur.lean.n})`);
  }
  if(stab?.last7?.top?.n)notes.push(`65% target: Top Picks last 7 days ${stab.last7.top.W}-${stab.last7.top.L} (${pct(stab.last7.top.hitRate)}); stabilization day ${stab.day} status ${stab.status}`);
  notes.push(`Checked ${observed.length} of ${upcoming.length} upcoming records at ${trace?.updated||(Number.isFinite(latestSeen)?new Date(latestSeen).toISOString():"unknown time")} (snapshot only), ${days.slice(-(LIMITS.recentResultDays+1)).length} days of results, rosters for ${[...loaded].join(", ")||"no leagues"}`);
  return{problems,notes};
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname)){
  const {problems,notes}=audit(process.cwd());
  for(const n of notes)console.log(n);
  fs.writeFileSync(process.argv[2]||"/tmp/integrity.txt",problems.join("\n")+(problems.length?"\n":""));
  console.log(problems.length?"Integrity problems:\n"+problems.join("\n"):"No integrity problems found.");
}
