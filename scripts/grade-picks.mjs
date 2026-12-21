// Brain part 2: the grader.
// Reads picks-log/DAY.json, looks up each player's real result in ESPN's game log
// (the same source and stat math the P$ site uses), and saves:
//   picks-results/DAY.json  -> per pick: value, W/L/P/V, and whether P$ beat the closing line
//   brain/record.json       -> the running scorecard (by league, score tier, stat, confidence)
// Free: ESPN only, no OddsPapi calls.
import fs from "node:fs";
import path from "node:path";
import {runGameIntelligence} from "./evolution-games.mjs";
import {runParlayReport} from "./parlay-shadow.mjs";
import {actualExposure} from "./workload-validation.mjs";
import {marketReliability} from "./market-reliability.mjs";
import {loadParticipation,noSnapsProof,offensiveSnapEvidence,etDate} from "./nfl-snaps.mjs";

const ROOT = process.cwd();
const LOG = path.join(ROOT, "picks-log");
const OUT = path.join(ROOT, "picks-results");
const BRAIN = path.join(ROOT, "brain");
const DAYS_BACK = Number(process.env.DAYS_BACK || 5);
// Unsettled picks keep getting retried this long (settled ones are only rechecked for 48h, so this is cheap).
const RETRY_DAYS = Number(process.env.RETRY_DAYS || 14);
const PATHS = { nba: "basketball/nba", nfl: "football/nfl", nhl: "hockey/nhl", mlb: "baseball/mlb" };
const GRADE_AFTER_H = 3.5;   // wait this long after start before grading

// ---- stat math copied from the P$ site (index.html) so grades match what users see ----
const COMBO = { pra: ["points", "totalRebounds", "assists"], pr: ["points", "totalRebounds"], pa: ["points", "assists"], ra: ["totalRebounds", "assists"], stocks: ["steals", "blocks"] };
const isP = g => g.n.innings != null;
const outs = ip => { const w = Math.floor(ip); return w * 3 + Math.round((ip - w) * 10); };
export const tval = (g, k) => k === "pK" ? (isP(g) ? g.n.strikeouts : NaN) : k === "pOuts" ? (isP(g) ? outs(g.n.innings) : NaN)
  : (isP(g) && ["hits", "runs", "RBIs", "tb", "hrr"].includes(k)) ? NaN
  : k === "tb" ? (g.n.atBats != null ? (g.n.hits || 0) + (g.n.doubles || 0) + 2 * (g.n.triples || 0) + 3 * (g.n.homeRuns || 0) : NaN)
  : k === "hrr" ? (g.n.atBats != null ? (g.n.hits || 0) + (g.n.runs || 0) + (g.n.RBIs || 0) : NaN)
  : k === "rry" ? (isFinite(g.n.rushingYards) || isFinite(g.n.receivingYards) ? (g.n.rushingYards || 0) + (g.n.receivingYards || 0) : NaN) : COMBO[k] ? COMBO[k].reduce((a, x) => a + (g.n[x] ?? NaN), 0)
  : k === "dd" ? (["points", "totalRebounds", "assists", "steals", "blocks"].filter(x => (g.n[x] ?? 0) >= 10).length >= 2 ? 1 : 0)
  : k === "threes" ? g.n["threePointFieldGoalsMade-threePointFieldGoalsAttempted"] : g.n[k];
const num = (name, v) => { if (v == null || v === "") return NaN; const s = String(v); return parseFloat(name.includes("-") ? s.split("-")[0] : s); };

export function gradeValue(v, line, dir) {
  if (!Number.isFinite(v)) return null;
  if (dir === "dd") return v === 1 ? "W" : "L";
  if (v === line) return "P";
  return (dir === "under" ? v < line : v > line) ? "W" : "L";
}
export const implied = a => { const n = Number(a); if (!Number.isFinite(n) || n === 0) return null; return n < 0 ? -n / (-n + 100) : 100 / (n + 100); };

// Did P$'s first price beat where Hard Rock closed? (the sharpest sign of a good pick)
export function closingLineValue(p) {
  const f = p.first, l = p.last;
  if (!f || !l || f.line == null || l.line == null || p.dir === "dd") return null;
  const sign = p.dir === "under" ? -1 : 1;
  const lineMove = Math.round((l.line - f.line) * sign * 100) / 100; // + = market moved our way after we picked
  const fp = implied(f.price), lp = implied(l.price);
  const probMove = fp != null && lp != null ? Math.round((lp - fp) * 1000) / 1000 : null; // + = our side got pricier
  let beat = null;
  if (lineMove > 0) beat = true;
  else if (lineMove < 0) beat = false;
  else if (probMove != null && Math.abs(probMove) >= 0.005) beat = probMove > 0;
  return { lineMove, probMove, beat };
}

// One ESPN game log -> { eventId: statsObject }
export function parseGameLog(j) {
  const names = j.names || [], out = {};
  for (const st of j.seasonTypes || []) for (const cat of st.categories || []) for (const ev of cat.events || []) {
    if (!ev.stats?.length) continue;
    const n = {};
    names.forEach((nm, i) => { const v = num(nm, ev.stats[i]); if (isFinite(v)) n[nm] = v; });
    // Add attempt counts for workload research without changing existing grade values.
    names.forEach((nm,i)=>{
      const pair={"fieldGoalsMade-fieldGoalsAttempted":"fieldGoalsAttempted","threePointFieldGoalsMade-threePointFieldGoalsAttempted":"threePointFieldGoalsAttempted","freeThrowsMade-freeThrowsAttempted":"freeThrowsAttempted"}[nm];
      const m=pair&&String(ev.stats[i]??"").match(/^(\d+)-(\d+)$/);
      if(m&&Number(m[1])<=Number(m[2]))n[pair]=Number(m[2]);
      if(["minutes","timeOnIcePerGame"].includes(nm)&&String(ev.stats[i]??"").includes(":"))n.workloadClockAmbiguous=true;
    });
    out[String(ev.eventId)] = n;
  }
  return out;
}

async function getJSON(url) {
  let last;
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "PropSmacker-Data/1.0" }, signal: AbortSignal.timeout(25000) });
      if (!r.ok) throw new Error("ESPN HTTP " + r.status);
      return await r.json();
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 800 * (a + 1))); }
  }
  throw last;
}

// Separate ESPN event summary provides final status and participation evidence.
export function parseEventEvidence(j,eid){
 const header=j?.header, comps=header?.competitions;
 if(String(header?.id||"")!==String(eid)||!Array.isArray(comps)||comps.length!==1||String(comps[0]?.id||"")!==String(eid))return null;
 const t=comps[0].status?.type;if(!t)return null;
 const name=String(t.name||"");
 const final=t.completed===true&&t.state==="post"&&/^STATUS_FINAL(?:_|$)/.test(name);
 const dnp=new Set(),active=new Set(),teamActive={};
 for(const team of j.boxscore?.players||[]){
  const abbr=String(team.team?.abbreviation||""),ids=new Set();
  for(const category of team.statistics||[])for(const row of category.athletes||[]){
   const id=String(row.athlete?.id||"");if(!id)continue;
   if(row.didNotPlay===true||row.inactive===true)dnp.add(id);
   else if(row.didNotPlay===false||Array.isArray(row.stats)&&row.stats.some(x=>typeof x==="number"?Number.isFinite(x):typeof x==="string"&&/^\s*\d+(?:\.\d+)?(?:[-:]\d+(?:\.\d+)?)?\s*$/.test(x))){active.add(id);ids.add(id);}
  }
  if(abbr)teamActive[abbr]=[...(teamActive[abbr]||[]),...ids];
 }
 const conflicts=[...dnp].filter(id=>active.has(id));
 // Active players per team: proves the team's box score is really posted before anyone is called absent.
 const teams=Object.fromEntries(Object.entries(teamActive).map(([t,ids])=>[t,new Set(ids.filter(id=>!dnp.has(id))).size]));
 return{final,status:name,dnp:[...dnp].filter(id=>!active.has(id)),active:[...active].filter(id=>!dnp.has(id)),conflicts,teams};
}
// Sportsbook rule: a player who doesn't play is a void (no win, no loss). ESPN often leaves inactive
// players out of the box score entirely, so those props used to sit unsettled until someone checked
// by hand. A missing player is settled as a void only when every check proves he didn't play:
//  - the game is final and at least 12 hours old (time for ESPN stat corrections),
//  - his team's box score is posted with a full rotation of active players,
//  - he is not listed active, DNP, or with conflicting evidence,
//  - his own ESPN game log loaded, has other games, and does NOT contain this game,
//  - NFL only: box scores skip players who played without recording a stat, so the free nflverse
//    snap counts must also cover this game and show him with zero snaps in every phase.
// Anything short of that stays pending. A later sign that he played reopens the grade.
export const ABSENT_AFTER_H=12;
const MIN_TEAM_ACTIVE={nba:5,nhl:8,nfl:11,mlb:9};
export function absentFromFinal(p,event,games,nowMs,nfl=null){
 const pid=String(p.pid),eid=String(p.eid),team=String(p.team||"");
 if(!event?.final||!team||!MIN_TEAM_ACTIVE[p.lg])return null;
 if(event.active?.includes(pid)||event.dnp?.includes(pid)||event.conflicts?.includes(pid))return null;
 if(!((nowMs-Date.parse(p.time))/36e5>=ABSENT_AFTER_H))return null;
 if(!(event.teams?.[team]>=MIN_TEAM_ACTIVE[p.lg]))return null;
 if(!games||typeof games!=="object"||games[eid]||Object.keys(games).length<1)return null;
 const evidence={teamActive:event.teams[team],gamelogGames:Object.keys(games).length};
 if(p.lg==="nfl"){
  if(!nfl||nfl.proof!==true)return null;
  evidence.snapCountsCovered=nfl.covered;
 }
 return evidence;
}
export function reviewedInactive(p,registry,event,now){
 if(registry?.version!==1||!event?.final||event.active?.includes(String(p.pid))||event.conflicts?.includes(String(p.pid)))return null;
 const date=Date.parse(registry.reviewedDate+"T00:00:00Z");
 if(!Number.isFinite(date)||date>now||!Array.isArray(registry.records))return null;
 const rows=registry.records.filter(x=>x.league===p.lg&&x.event===String(p.eid)&&x.player===String(p.pid));
 if(rows.length!==1)return null;
 const r=rows[0];
 if(r.status!=="inactive"||r.name!==p.n||r.team!==p.team||r.opp!==p.opp||Date.parse(r.time)!==Date.parse(p.time)||!(Date.parse(p.time)<now))return null;
 try{
  const u=new URL(r.url);
  if(u.protocol!=="https:"||u.username||u.password||!["www.nba.com","ak-static.cms.nba.com","www.bengals.com","www.buffalobills.com","www.patriots.com"].includes(u.hostname))return null;
 }catch{return null;}
 return {url:r.url,reviewedDate:registry.reviewedDate,event:r.event,player:r.player};
}
export const ABSENT_SOURCE="ESPN final + absent from box score and game log";
const SNAP_SOURCE="ESPN final + player gamelog + nflverse offensive snaps";
const snapMarket=k=>k==="receptions"||k==="receivingYards";
export function verifiedSnapResult(r,p){
 const v=r?.verification,e=v?.evidence;
 if(v?.version!==1||v.source!==SNAP_SOURCE||v.participation!=="offensive_snaps"||v.final!==true||
    !["W","L","P"].includes(r.r)||r.v!==0||!snapMarket(e?.market)||e.receptions!==0||e.receivingYards!==0||
    !Number.isSafeInteger(e.offenseSnaps)||e.offenseSnaps<1||!Number.isSafeInteger(e.covered)||e.covered<20||
    !/^\d{9}[a-z]{3}$/.test(e.game)||e.game.slice(0,8)!==e.date||!e.team||!e.opp||e.team===e.opp||!e.player||!e.event)return false;
 return !p||(p.lg==="nfl"&&e.event===String(p.eid)&&e.player===String(p.pid)&&e.market===p.k&&
    e.team===p.team&&e.opp===p.opp&&e.date===etDate(p.time));
}
export function verifiedResult(r){
 const v=r?.verification;
 if(v?.participation==="offensive_snaps")return verifiedSnapResult(r);
 return v?.version===1&&v.final===true&&(v.source==="ESPN event summary + player gamelog"||(r.r==="V"&&v.source==="ESPN final + reviewed official inactive"&&v.participation==="reviewed_inactive"&&typeof v.evidence?.url==="string")||(r.r==="V"&&v.source===ABSENT_SOURCE&&v.participation==="absent_final"&&Number.isFinite(v.evidence?.teamActive)));
}
function quarantine(results,key,prior,reason,at){
 if(!prior)return;
 const history=(results.quarantined||={})[key]||=[];
 history.push({at,reason,prior});
 delete results.results[key];
}
// Verify final status before grading. Missing or ambiguous data remain pending.
// Recent grades are rechecked; unchanged verified grades retain their initial timestamp.
export async function gradeDay(log,results,fetchLog,nowMs=Date.now(),fetchEvent=async()=>null,inactiveRegistry=null,fetchParticipation=null){
 let graded=0,pending=0,changed=0;const health={unverifiedRemoved:0,nonFinal:0,unavailableEvent:0,missingStats:0,corrections:0,verified:0,explicitDnp:0,reviewedInactive:0,absentFinal:0};
 const at=new Date(nowMs).toISOString(),unresolved=[];
 for(const [key,p] of Object.entries(log.picks||{})){
  const age=(nowMs-Date.parse(p.time))/36e5;
  let prior=results.results[key];
  if(prior&&(!verifiedResult(prior)||(prior.verification?.participation==="offensive_snaps"&&!verifiedSnapResult(prior,p)))){
   quarantine(results,key,prior,"legacy_unverified",at);prior=null;changed++;health.unverifiedRemoved++;
  }
  if(!(age>=GRADE_AFTER_H)){if(!prior)pending++;continue}
  // Bound routine correction requests; initial verification still uses the full grading window.
  const priorSnap=prior?.verification?.participation==="offensive_snaps";
  if(prior&&age>48&&!priorSnap)continue;
  // Evidence only: a missing record is never a result. A void needs proof he didn't play (absentFromFinal).
  const note=reason=>{if(!prior)unresolved.push({key,league:p.lg,event:String(p.eid),player:String(p.pid),market:p.k,side:p.dir,time:p.time,featured:p.first?.top===true,reason});};
  let event;try{event=await fetchEvent(p.lg,p.eid)}catch{}
  if(!event){health.unavailableEvent++;note("event_evidence_unavailable");if(!prior)pending++;continue}
  if(!event.final){health.nonFinal++;note("event_not_final");if(prior){quarantine(results,key,prior,"event_not_final",at);changed++;}pending++;continue}
  if(event.conflicts?.includes(String(p.pid))||(event.active.includes(String(p.pid))&&event.dnp.includes(String(p.pid)))){
   if(prior){quarantine(results,key,prior,"participation_evidence_conflict",at);prior=null;changed++;health.corrections++;}
   health.missingStats++;note("participation_evidence_conflict");pending++;continue;
  }
  let r,v=null,workloadActual=null,official=null;
  if(prior?.verification?.participation==="reviewed_inactive"&&event.active.includes(String(p.pid))){
   quarantine(results,key,prior,"participation_evidence_conflict",at);prior=null;changed++;health.corrections++;
  }
  if(prior?.verification?.participation==="absent_final"&&event.active.includes(String(p.pid))){
   quarantine(results,key,prior,"participation_evidence_conflict",at);prior=null;changed++;health.corrections++;
  }
  let absent=null,snapEvidence=null;
  if(event.dnp.includes(String(p.pid))){r="V";health.explicitDnp++;}
  else if((official=reviewedInactive(p,inactiveRegistry,event,nowMs))){r="V";health.reviewedInactive++;}
  else{
   let games,logFailed=false;try{games=await fetchLog(p.lg,p.pid)}catch{logFailed=true;}
   const n=games?.[String(p.eid)],isActive=event.active.includes(String(p.pid));
   let waitingOnSnaps=false;
   if(!isActive&&!logFailed){
    let nfl=null;
    if(p.lg==="nfl"){
     let part=null;try{part=fetchParticipation?await fetchParticipation():null}catch{}
     // Positive participation is not a stat. Require both explicit zeros in
     // this event’s player log and the original line before grading either.
     if(age>=ABSENT_AFTER_H&&snapMarket(p.k)&&["over","under"].includes(p.dir)&&p.first&&n?.receptions===0&&n.receivingYards===0&&
        (n.receivingTargets===undefined||n.receivingTargets===0)){
      const snaps=offensiveSnapEvidence(part,p,event);
      if(snaps)snapEvidence={...snaps,market:p.k,receptions:n.receptions,receivingYards:n.receivingYards};
     }
     const proof=noSnapsProof(part,p.pid,p.time,event.active);
     nfl=proof?{proof:true,covered:proof.covered}:null;
     waitingOnSnaps=!nfl&&proof!==false&&!!absentFromFinal(p,event,games,nowMs,{proof:true,covered:0});
    }
    absent=absentFromFinal(p,event,games,nowMs,nfl);
   }
   if(priorSnap&&!isActive&&!snapEvidence&&prior){
    quarantine(results,key,prior,"participation_evidence_changed",at);prior=null;changed++;health.corrections++;
   }
   if(!absent&&prior?.verification?.participation==="absent_final"){
    // The evidence that he sat out no longer holds: reopen instead of keeping a stale void.
    quarantine(results,key,prior,"participation_evidence_changed",at);prior=null;changed++;health.corrections++;
   }
   if(absent){r="V";health.absentFinal++;}
   else{
    if(!n||(!isActive&&!snapEvidence)||!["over","under","dd"].includes(p.dir)||!Number.isFinite(p.line)){
     health.missingStats++;note(!isActive?(waitingOnSnaps?"awaiting_nfl_snap_counts":"participation_unverified"):logFailed?"gamelog_fetch_failed":!n?"event_missing_from_gamelog":"invalid_market_or_line");if(!prior)pending++;continue;
    }
    v=tval({n},p.k);
    if(p.first&&(!Number.isFinite(p.first.line)||p.first.line!==p.line)){health.missingStats++;note("original_line_mismatch");if(!prior)pending++;continue;}
    r=gradeValue(v,p.first?.line??p.line,p.dir);
    if(!r||(p.dir==="dd"&&!["points","totalRebounds","assists","steals","blocks"].every(k=>Number.isFinite(n[k])))||(p.k==="rry"&&!["rushingYards","receivingYards"].every(k=>Number.isFinite(n[k])))||(p.k==="tb"&&!["hits","doubles","triples","homeRuns"].every(k=>Number.isFinite(n[k])))||(p.k==="hrr"&&!["hits","runs","RBIs"].every(k=>Number.isFinite(n[k])))){
     health.missingStats++;note("missing_or_incomplete_market_stats");if(!prior)pending++;continue;
    }
    workloadActual=actualExposure(p,n,at);
   }
  }
  health.verified++;
  if(prior&&prior.r===r&&prior.v===v){
   if(priorSnap&&!snapEvidence){
    prior.verification={version:1,source:"ESPN event summary + player gamelog",final:true,status:event.status,participation:"boxscore_active",verifiedAt:at};changed++;
   }
   // Preserve the original grading timestamp. Capture evidence only on existing rechecks.
   if(workloadActual&&(!prior.workloadActual||prior.workloadActual.metric!==workloadActual.metric||prior.workloadActual.value!==workloadActual.value)){prior.workloadActual=workloadActual;changed++;}
   else if(!workloadActual&&prior.workloadActual){delete prior.workloadActual;changed++;}
   continue;
  }
  if(prior){quarantine(results,key,prior,"stat_correction",at);health.corrections++;}
  results.results[key]={v,r,at,clv:closingLineValue(p),...(workloadActual?{workloadActual}:{}),verification:snapEvidence?
   {version:1,source:SNAP_SOURCE,final:true,status:event.status,participation:"offensive_snaps",verifiedAt:at,evidence:snapEvidence}:
   {version:1,source:official?"ESPN final + reviewed official inactive":absent?ABSENT_SOURCE:"ESPN event summary + player gamelog",final:true,status:event.status,participation:official?"reviewed_inactive":absent?"absent_final":r==="V"?"explicit_dnp":"boxscore_active",verifiedAt:at,...(official?{evidence:official}:absent?{evidence:absent}:{})}};
  graded++;changed++;
 }
 return{graded,pending,changed,health,unresolved};
}

// ---- scorecard ----
const tier = ai => ai >= 70 ? "70+" : ai >= 65 ? "65-69" : ai >= 60 ? "60-64" : ai >= 55 ? "55-59" : "<55";
const probBucket = p => { const b = Math.min(0.9, Math.floor(p * 20) / 20); return b.toFixed(2) + "-" + (b + 0.05).toFixed(2); };
// The new 10,000-sim model went live on this day; its record starts fresh. Older days are kept in an archive file.
export const MODEL_START = process.env.MODEL_START || "2026-12-03";
const STRONG = 80; // same cut as the site's "Strong" rating
// Profit for a 1-unit bet at the Hard Rock price P$ saw when it made the pick.
export function unitResult(price, r) {
  const a = Number(price);
  if (!Number.isFinite(a) || a === 0 || (a > -100 && a < 100)) return null;
  if (r === "W") return a > 0 ? a / 100 : 100 / -a;
  if (r === "L") return -1;
  return 0;
}
// Original observations are immutable. A later quote is not the wager that was graded.
function blank() { return { W: 0, L: 0, P: 0, V: 0, probSum: 0, probabilityCount: 0, decided: 0, clvBeat: 0, clvLost: 0, changedLine: 0, units: 0, staked: 0 }; }
const validPrice = a => typeof a === "number" && Number.isFinite(a) && Math.abs(a) >= 100;
const validProbability = p => typeof p === "number" && Number.isFinite(p) && p >= 0 && p <= 1;
// Legacy archives lacking a first snapshot may use the original flat fields, explicitly counted.
function original(p) {
  if (!p.first) return { line: p.line, price: p.price, prob: p.prob, ai: p.ai, top: p.top === true, rating: p.rating };
  return { ...p.first, rating: p.first.rating ?? p.rating };
}
// Cards label picks by their score. Before Dec 14 a TRAP cut lowered the score without the logged
// rating (users saw Lean, the log said Good), so records file those under what users saw.
export function shownRating(p, f = original(p)) {
  const score = typeof f.ai === "number" && Number.isFinite(f.ai) ? f.ai : null;
  const band = score === null ? null : score >= STRONG ? "Strong" : score >= 65 ? "Good" : "Lean";
  const logged = ["Strong","Good","Lean"].includes(f.rating) ? f.rating : null;
  const trap = Array.isArray(p.features?.trap) ? p.features.trap.length > 0 : !!p.features?.trap;
  return band && logged && band !== logged && trap ? band : logged ?? band ?? "unknown";
}
export { original };
function add(b, p, res, f) {
  b[res.r]++;
  if (res.r === "W" || res.r === "L") {
    b.decided++;
    if (validProbability(f.prob)) { b.probSum += f.prob; b.probabilityCount++; }
  }
  // A different threshold is not a comparable price. Keep the movement count separate.
  const l=p.last;
  if (["over","under"].includes(p.dir) && p.first && l && Number.isFinite(f.line) && Number.isFinite(l.line) &&
      Date.parse(f.at) < Date.parse(l.at) && Date.parse(l.at) < Date.parse(p.time)) {
    if (l.line !== f.line) b.changedLine++;
    else if (validPrice(f.price) && validPrice(l.price)) {
      const move=implied(l.price)-implied(f.price);
      if (move >= .005) b.clvBeat++;
      else if (move <= -.005) b.clvLost++;
    }
  }
  if (["W","L","P"].includes(res.r) && validPrice(f.price)) {
    const u = unitResult(f.price, res.r);
    if (u !== null) { b.units += u; b.staked++; }
  }
}
function finish(b) {
  return { W: b.W, L: b.L, P: b.P, V: b.V, hitRate: b.decided ? Math.round(1000 * b.W / b.decided) / 1000 : null,
    expected: b.probabilityCount ? Math.round(1000 * b.probSum / b.probabilityCount) / 1000 : null,
    probabilityCount:b.probabilityCount,
    beatClose: b.clvBeat + b.clvLost ? Math.round(1000 * b.clvBeat / (b.clvBeat + b.clvLost)) / 1000 : null,
    comparablePriceMoves:b.clvBeat+b.clvLost, changedLine:b.changedLine, n: b.decided,
    units: Math.round(100 * b.units) / 100, roi: b.staked ? Math.round(1000 * b.units / b.staked) / 1000 : null, priced: b.staked };
}
export function buildRecord(pairs) {
  const topByLeague = {}, recentTop = [];
  const groups = { all: blank(), topPicks: blank(), strong: blank(), research: blank() }, by = { league: {}, tier: {}, stat: {}, confidence: {}, rating: {}, model: {}, policy: {} };
  const atTip = { topPicks: blank(), strong: blank(), good: blank(), marketMovedDown: blank(), excludedChangedLine: 0 };
  let relabeled=0;
  const integrity={missingFirst:0,invalidGrade:0,lineOrGradeMismatch:0,invalidPregame:0,missingOriginalPrice:0,missingOriginalProbability:0,missingOriginalRating:0};
  for (const [p, res] of pairs) {
    if (!["W","L","P","V"].includes(res?.r)) { integrity.invalidGrade++; continue; }
    const f=original(p);
    if (!p.first) integrity.missingFirst++;
    if (p.first) {
      if (!(Date.parse(f.at)<Date.parse(p.time))) {integrity.invalidPregame++;continue;}
      if (!Number.isFinite(f.line)||f.line!==p.line|| (res.r!=="V" && (!["over","under","dd"].includes(p.dir)||gradeValue(res.v,f.line,p.dir)!==res.r))) { integrity.lineOrGradeMismatch++;continue; }
    }
    if (["W","L","P"].includes(res.r)&&!validPrice(f.price)) integrity.missingOriginalPrice++;
    if (["W","L"].includes(res.r)&&!validProbability(f.prob)) integrity.missingOriginalProbability++;
    const score=typeof f.ai==="number"&&Number.isFinite(f.ai)?f.ai:null;
    const logged=["Strong","Good","Lean"].includes(f.rating)?f.rating:null,rating=shownRating(p,f);
    if(rating!==logged&&logged)relabeled++;
    if(rating==="unknown")integrity.missingOriginalRating++;
    // Research-held markets are never A.I. recommendations (kept off the board), so they get their own
    // line instead of being counted as Lean picks.
    if (p.features?.researchOnly === true && f.top !== true) { add(groups.research, p, res, f); continue; }
    add(groups.all, p, res, f);
    if (f.top===true) {
      add(groups.topPicks, p, res, f);
      add(topByLeague[p.lg] ||= blank(), p, res, f);
      // Public list of featured picks: what users saw as Today's Top Picks, with the original line/price.
      recentTop.push({ d: String(p.time||"").slice(0,10), time: p.time, lg: p.lg, n: p.n, team: p.team, opp: p.opp, ha: p.ha, k: p.k, label: p.label, dir: p.dir, line: f.line, price: validPrice(f.price) ? f.price : null, rating, r: res.r, v: Number.isFinite(res.v) ? res.v : null });
    }
    if (rating==="Strong") add(groups.strong, p, res, f);
    // At tip: the label users saw on the last pregame snapshot (market re-check included), at the same graded line.
    const l=p.last;
    if (l && Number.isFinite(l.ai) && Date.parse(l.at) < Date.parse(p.time)) {
      if (l.line !== f.line) atTip.excludedChangedLine++;
      else {
        const tipRating = l.ai >= STRONG ? "Strong" : l.ai >= 65 ? "Good" : "Lean";
        if (l.top === true) add(atTip.topPicks, p, res, f);
        if (tipRating === "Strong") add(atTip.strong, p, res, f);
        if (tipRating === "Good") add(atTip.good, p, res, f);
        if (l.marketMove?.dropped === true) add(atTip.marketMovedDown, p, res, f);
      }
    }
    for (const [g, k] of [["league", p.lg], ["tier", score===null?"unknown":tier(score)], ["stat", p.lg + ":" + p.k], ["confidence", validProbability(f.prob)?probBucket(f.prob):"unknown"],["rating",rating],["model",p.model||"unversioned"],["policy",p.lg+":"+(p.ratingPolicy||"legacy")]])
      add(by[g][k] ||= blank(), p, res, f);
  }
  const out = { version:2, updated: new Date().toISOString(), integrity, note: "First observed line, price, probability, rating and top status; no later-quote substitution. Legacy flat records counted separately in integrity.missingFirst. Expected uses available original probabilities only. beatClose is directional price movement at unchanged threshold between first and last observed pregame quotes, not verified closing odds; changed thresholds excluded. Units/ROI are hypothetical equal-unit results at original prices. Research-held markets (not recommendations) are counted only in research.", relabeledToCardRating: relabeled, all: finish(groups.all), topPicks: finish(groups.topPicks), strong: finish(groups.strong), research: finish(groups.research) };
  for (const g of Object.keys(by)) out[g] = Object.fromEntries(Object.entries(by[g]).sort().map(([k, b]) => [k, finish(b)]));
  // Read by the site's Record tab so every user sees the same official record.
  out.atTip = { note: "Label from the last pregame snapshot (after the market re-check, market-recheck-v1 from Dec 16, 2026), graded at the original line and price; picks whose line changed are excluded.", topPicks: finish(atTip.topPicks), strong: finish(atTip.strong), good: finish(atTip.good), marketMovedDown: finish(atTip.marketMovedDown), excludedChangedLine: atTip.excludedChangedLine };
  out.topByLeague = Object.fromEntries(Object.entries(topByLeague).sort().map(([k, b]) => [k, finish(b)]));
  out.recentTop = recentTop.sort((a, b) => String(b.time).localeCompare(String(a.time)) || String(a.n).localeCompare(String(b.n))).slice(0, 150);
  return out;
}

async function main() {
  if (!fs.existsSync(LOG)) { console.log("No pick log yet."); return; }
  fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(BRAIN, { recursive: true });
  const cache = new Map();
  const fetchLog = (lg, pid) => {
    const k = lg + "|" + pid;
    if (!cache.has(k)) cache.set(k, getJSON("https://site.web.api.espn.com/apis/common/v3/sports/" + PATHS[lg] + "/athletes/" + pid + "/gamelog").then(parseGameLog));
    return cache.get(k);
  };
  const events=new Map();
  const fetchRawEvent=(lg,eid)=>{
   const key=lg+"|"+eid;
   if(!PATHS[lg]||!/^\d+$/.test(String(eid)))return Promise.resolve(null);
   if(!events.has(key))events.set(key,getJSON("https://site.api.espn.com/apis/site/v2/sports/"+PATHS[lg]+"/summary?event="+encodeURIComponent(eid)).then(j=>j));
   return events.get(key);
  };
  const fetchEvent=(lg,eid)=>fetchRawEvent(lg,eid).then(j=>parseEventEvidence(j,eid));
  const health={updated:new Date().toISOString(),version:1,daysBack:DAYS_BACK,retryDays:RETRY_DAYS,eventsQueried:0,counts:{},unresolved:[],outsideRecheckWindow:[]};
  let inactiveRegistry=null;
  try{inactiveRegistry=JSON.parse(fs.readFileSync(path.join(ROOT,"config","verified-inactive.json"),"utf8"))}catch(e){console.warn("Reviewed inactive registry unavailable:",e.message);}
  const cutoff = Date.now() - Math.max(DAYS_BACK, RETRY_DAYS) * 864e5;
  // NFL snap counts are only downloaded if an NFL player is missing from a final box score.
  let participation=null;const fetchParticipation=()=>(participation||=loadParticipation());
  const files = fs.readdirSync(LOG).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files) {
    if(f.slice(0,10)<MODEL_START)continue; // preserve the older model archive
    if (Date.parse(f.slice(0, 10) + "T23:59:59Z") < cutoff) {
      // Quarantine unverified current-model history even outside the correction window.
      if(f.slice(0,10)>=MODEL_START){const rf=path.join(OUT,f);if(fs.existsSync(rf)){const data=JSON.parse(fs.readFileSync(rf,"utf8"));let changed=false;for(const [k,res] of Object.entries(data.results||{}))if(!verifiedResult(res)){quarantine(data,k,res,"legacy_unverified_outside_recheck_window",new Date().toISOString());health.counts.unverifiedRemoved=(health.counts.unverifiedRemoved||0)+1;changed=true;}if(changed)fs.writeFileSync(rf,JSON.stringify(data));}}
      // Keep older unsettled identities visible even after the routine retry window.
      const archived=JSON.parse(fs.readFileSync(path.join(LOG,f),"utf8")).picks||{},rf=path.join(OUT,f);
      const settled=fs.existsSync(rf)?JSON.parse(fs.readFileSync(rf,"utf8")).results||{}:{};
      for(const [key,p] of Object.entries(archived))if(!settled[key]&&Date.parse(p.time)<Date.now()-GRADE_AFTER_H*36e5)health.outsideRecheckWindow.push({key,league:p.lg,event:String(p.eid),player:String(p.pid),market:p.k,time:p.time,featured:p.first?.top===true,reason:"outside_routine_recheck_window"});
      continue;
    }
    const log = JSON.parse(fs.readFileSync(path.join(LOG, f), "utf8"));
    const rf = path.join(OUT, f);
    const results = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf, "utf8")) : { version: 1, date: f.slice(0, 10), results: {} };
    const { graded, pending, changed, health:counts, unresolved } = await gradeDay(log, results, fetchLog, Date.now(),fetchEvent,inactiveRegistry,fetchParticipation);
    health.unresolved.push(...unresolved);
    for(const [k,v] of Object.entries(counts))health.counts[k]=(health.counts[k]||0)+v;
    if (changed) { results.updated = new Date().toISOString(); fs.writeFileSync(rf, JSON.stringify(results)); }
    const rs = Object.values(results.results);
    console.log(f.slice(0, 10) + ": graded " + graded + " now, " + pending + " still pending | W " + rs.filter(r => r.r === "W").length + " L " + rs.filter(r => r.r === "L").length + " P " + rs.filter(r => r.r === "P").length + " V " + rs.filter(r => r.r === "V").length);
  }
  // Rebuild the scorecard from every graded day: the current model's days go in record.json,
  // anything before MODEL_START is kept (not deleted) in an archive scorecard.
  const pairs = [], old = [];
  for (const f of fs.readdirSync(OUT).filter(f => f.endsWith(".json"))) {
    const lf = path.join(LOG, f); if (!fs.existsSync(lf)) continue;
    const log = JSON.parse(fs.readFileSync(lf, "utf8")).picks || {};
    const into = f.slice(0, 10) >= MODEL_START ? pairs : old;
    for (const [k, res] of Object.entries(JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8")).results || {})) if (log[k]) into.push([log[k], res]);
  }
  // Reuse the exact ESPN event-summary cache across player and game grading.
  await runGameIntelligence(ROOT,fetchRawEvent);
  health.eventsQueried=events.size;health.updated=new Date().toISOString();fs.writeFileSync(path.join(BRAIN,"sentinel-grading.json"),JSON.stringify(health,null,2)+"\n");
  const record = { modelStart: MODEL_START, ...buildRecord(pairs.filter(([,res])=>verifiedResult(res))) };
  fs.writeFileSync(path.join(BRAIN, "record.json"), JSON.stringify(record, null, 1));
  fs.writeFileSync(path.join(BRAIN,"market-reliability.json"),JSON.stringify(marketReliability(pairs),null,2)+"\n");
  try{const {buildStabilization}=await import("./stabilization.mjs");fs.writeFileSync(path.join(BRAIN,"stabilization.json"),JSON.stringify(buildStabilization(pairs.filter(([,res])=>verifiedResult(res))),null,1)+"\n");}catch(e){console.warn("Stabilization report unavailable:",e.message);}
  if (old.length) fs.writeFileSync(path.join(BRAIN, "record-archive-before-" + MODEL_START + ".json"), JSON.stringify({ modelEnd: MODEL_START, ...buildRecord(old) }, null, 1));
  try{runParlayReport(ROOT,verifiedResult,new Date().toISOString());}catch(e){console.warn("Parlay research report unavailable:",e.message);}
  const a = record.all, t = record.topPicks;
  console.log("Scorecard since " + MODEL_START + ": all picks " + a.W + "-" + a.L + " (hit " + a.hitRate + " vs expected " + a.expected + ", beat close " + a.beatClose + ", " + a.units + "u, ROI " + a.roi + ") | top picks " + t.W + "-" + t.L + " | Strong " + record.strong.W + "-" + record.strong.L + " (" + record.strong.units + "u)");
}

// No top-level await: stabilization.mjs imports this file, and a pending top-level await
// here would deadlock that import (Node exits 13 before anything is saved).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main().catch(e => { console.error(e); process.exit(1); });
