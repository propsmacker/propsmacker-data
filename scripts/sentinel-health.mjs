// Read-only health report; no API calls, model changes or automatic promotion.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {assessFreshness} from "./unify-freshness.mjs";
import {marketWatchdog} from "./watchdog-market.mjs";
import {unifiedWatchdog} from "./watchdog-unified.mjs";
const reports=["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning","evolution-redistribution","evolution-environment","evolution-games","evolution-weather"];
// Compare actual prepared event pairs, not just a fresh dataset timestamp.
const slateDay=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const teamName=s=>typeof s==="string"?s.toLowerCase().replace(/[^a-z0-9]/g,""):"";
export function slateAlignment(fixtures,dataset,lg,now){
 const stamp=Date.parse(dataset?.generatedAt);
 if(!Number.isFinite(stamp)||stamp>now||!Array.isArray(dataset?.teams))return null;
 const counts={matched:0,notYetInWindow:0,missingInWindow:0,invalidFixture:0};
 const buildDay=slateDay(stamp),currentDay=slateDay(now);
 for(const g of fixtures){
  const start=Date.parse(g.start),home=teamName(g.home),away=teamName(g.away);
  if(!Number.isFinite(start)||!home||!away||home===away){counts.invalidFixture++;continue}
  const eligible=dataset.teams.filter(t=>t?.eid&&t.live!==true&&Math.abs(Date.parse(t.time)-start)<=15*6e4);
  const hs=eligible.filter(t=>t.ha==="home"&&teamName(t.name)===home),as=eligible.filter(t=>t.ha==="away"&&teamName(t.name)===away);
  if(hs.length===1&&as.length===1&&String(hs[0].eid)===String(as[0].eid)){counts.matched++;continue}
  // The builder uses one Eastern calendar day outside NFL. An uncovered future
  // day is expected only until that day arrives; never excuse a current-day gap.
  if(lg!=="nfl"&&slateDay(start)>buildDay&&slateDay(start)>currentDay)counts.notYetInWindow++;
  else counts.missingInWindow++;
 }
 return counts;
}
// Check actual player rows, not only prepared team fixtures. Independent of builder selection.
export function nflFixtureIntegrity(dataset,now){
 const stamp=Date.parse(dataset?.generatedAt);
 if(!Number.isFinite(stamp)||stamp>now||now-stamp>6*36e5||!Array.isArray(dataset?.teams)||!Array.isArray(dataset?.TP))return null;
 const groups=new Map();
 for(const t of dataset.teams){
  const start=Date.parse(t?.time);
  if(!t?.id||!t.eid||!t.ab||t.live===true||!(start>now))continue;
  const rows=groups.get(String(t.id))||[];rows.push(t);groups.set(String(t.id),rows);
 }
 const report={checked:0,missing:[],misassigned:[],ambiguous:[]};
 for(const [id,rows] of groups){
  rows.sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  const target=rows[0],start=Date.parse(target.time);
  if(start-now>12*36e5)continue;
  if(rows.filter(r=>Date.parse(r.time)===start).length!==1){report.ambiguous.push({team:target.ab,event:String(target.eid)});continue;}
  report.checked++;
  const own=dataset.TP.filter(p=>String(p.t?.id)===id&&p.t?.ab===target.ab);
  const correct=own.filter(p=>String(p.t.eid)===String(target.eid)&&Date.parse(p.t.time)===start);
  if(correct.length)continue;
  const later=own.filter(p=>rows.some(r=>String(r.eid)===String(p.t.eid)&&Date.parse(r.time)===Date.parse(p.t.time)&&Date.parse(r.time)>start));
  const evidence={team:target.ab,event:String(target.eid),kickoff:target.time};
  if(later.length)report.misassigned.push({...evidence,laterEvents:[...new Set(later.map(p=>String(p.t.eid)))],playerRows:later.length});
  else report.missing.push(evidence);
 }
 return report;
}
export function assess(inputs,now=Date.now(),outcomes={},feeds=null){
 const checks=[],add=(name,status,detail)=>checks.push({name,status,detail});
 for(const name of reports){
  const r=inputs[name],t=Date.parse(r?.updated),age=(now-t)/36e5;
  if(outcomes[name]&&outcomes[name]!=="success")add(name,"error","Workflow step "+outcomes[name]);
  else if(!r||!Number.isFinite(t)||age< -0.1||age>2)add(name,"error","Missing, invalid, future or stale report");
  else add(name,"ok","Report current");
 }
 const g=inputs["sentinel-grading"]?.counts||{};
 if(g.unavailableEvent>0)add("event_verification","warning",g.unavailableEvent+" candidate checks lacked event evidence");
 if(g.missingStats>0)add("stat_coverage","warning",g.missingStats+" candidate checks lacked participation or complete stats");
 const grading=inputs["sentinel-grading"],unresolved=grading?.unresolved,older=grading?.outsideRecheckWindow;
 if(Array.isArray(unresolved)&&unresolved.length){
  const featured=unresolved.filter(p=>p.featured===true).length;
  add("grading_pending_evidence","warning",unresolved.length+" unresolved grades; "+featured+" originally featured; exact reasons in sentinel-grading.json");
 }
 if(Array.isArray(older)&&older.length)add("grading_older_backlog","warning",older.length+" unsettled records outside routine retry window; manual evidence review required");
 const injury=inputs["evolution-injury"]?.coverage,role=inputs["evolution-role"];
 if(injury?.logged>0&&!injury.firstCaptured)add("injury_first_capture","collecting","No prospective first observations yet");
 if(role?.all?.n===0)add("role_validation","collecting","No settled paired role forecasts yet");
 const games=inputs["evolution-games"];
 if(games?.coverage?.logged===0)add("game_snapshot_coverage","collecting","No centrally captured game forecasts yet");
 if(games?.coverage?.invalid>0)add("game_integrity","warning",games.coverage.invalid+" invalid game records");
 if(games?.snapshotHealth){
  const snapshot=games.snapshotHealth;
  const age=(now-Date.parse(snapshot.updated))/36e5;
  if(!Number.isFinite(age)||age<-.1||age>6)add("game_snapshot_freshness","warning","Game capture health missing, invalid, future or more than 6h old");
  for(const [lg,h] of Object.entries(snapshot.leagues||{})){
   if(["hook_missing","error","timeout","unavailable","empty_capture"].includes(h.status))add("game_capture_"+lg,"warning",h.status);
   else if(h.rejected>0)add("game_capture_"+lg,"warning",h.rejected+" records failed strict capture checks");
   const d=h.diagnostics;
   if(!d||!Number.isSafeInteger(d.fixtures)||d.fixtures<0)continue;
   // Reconcile the same published source timestamps at capture time. Never
   // dismiss active-day misses or infer coverage from a different feed revision.
   const capturedAt=Date.parse(snapshot.updated),player=feeds?.players?.[lg],lines=feeds?.lines;
   const comparable=Number.isFinite(capturedAt)&&age>=0&&age<=6&&lines?.bookmaker==="hardrockbet"&&Array.isArray(lines.games)&&!!player?.generatedAt&&
    snapshot.sourceReads?.["lines.json"]?.at===lines.updated&&snapshot.sourceReads?.["player-data/"+lg+".json"]?.at===player.generatedAt;
   const fixtures=comparable?lines.games.filter(f=>String(f.league||"").toLowerCase()===lg&&f.live!==true&&Date.parse(f.start)>capturedAt):[];
   const scoped=comparable?slateAlignment(fixtures,player,lg,capturedAt):null;
   const futureOnly=lg!=="nfl"&&scoped&&scoped.notYetInWindow>0&&scoped.missingInWindow===0&&scoped.invalidFixture===0&&
    fixtures.length===d.fixtures&&d.unmatchedTeams===scoped.notYetInWindow&&d.simulated===scoped.matched&&d.filtered===0&&h.status==="ok"&&h.rejected===0&&
    slateDay(capturedAt)===slateDay(now)&&fixtures.every(f=>Date.parse(f.start)>now);
   const misses=["unmatchedTeams","missingMarkets","insufficientHistory"].filter(k=>Number.isSafeInteger(d[k])&&d[k]>0&&!(k==="unmatchedTeams"&&futureOnly));
   if(misses.length)add("game_coverage_"+lg,"warning",misses.map(k=>k+"="+d[k]).join(", ")+"; fixtures="+d.fixtures+"; partial coverage must not be treated as healthy");
   else if(futureOnly)add("game_coverage_"+lg,"collecting",scoped.matched+" matched and simulated; "+scoped.notYetInWindow+" future fixtures outside current Eastern build window; not a full future slate check");
   if(d.fixtures>0&&d.simulated===0)add("game_simulation_"+lg,"warning","No fixture simulated despite "+d.fixtures+" reported fixtures");
  }
 }
 else add("game_capture","collecting","Awaiting first game snapshot after frontend deployment");
 const weather=inputs["evolution-weather"];
 if(weather){
  const w=weather.latestSnapshot,age=(now-Date.parse(w?.updated))/36e5;
  if(!w||!Number.isFinite(age)||age<-.1||age>6)add("weather_capture_freshness","warning","Missing or stale NFL weather capture; cannot verify coverage");
  else if(!Number.isSafeInteger(w.events)||w.events<0||!w.classes||Object.values(w.classes).some(n=>!Number.isSafeInteger(n)||n<0)||Object.values(w.classes).reduce((s,n)=>s+n,0)!==w.events)add("weather_capture_integrity","warning","Invalid weather coverage counters");
  else if(w.events===0)add("weather_capture_coverage","collecting","No pregame NFL candidates captured; not a full slate or live weather check");
  else{
   const missing=["unknown","invalid","not_captured","inconsistent"].reduce((s,k)=>s+(w.classes[k]||0),0);
   add("weather_capture_coverage",missing?"warning":"ok",missing+" of "+w.events+" captured NFL candidate events lack valid weather context; not full-slate coverage");
  }
  if(!weather.all?.n)add("weather_validation","collecting","Awaiting verified settled pregame weather records");
 }
 const env=inputs["evolution-environment"];
 if(env?.all?.n===0)add("environment_validation","collecting","No settled game-environment forecasts yet");
 if(env?.sharedScenarioPairs?.n===0)add("environment_pair_validation","collecting","No settled same-game shared-scenario comparisons yet");
 const red=inputs["evolution-redistribution"];
 if(red?.all?.n===0)add("redistribution_validation","collecting","No settled teammate-context forecasts yet");
 if(feeds){
  const u=feeds.unifyContext,ua=(now-Date.parse(u?.updated))/36e5;
  if(!u||!Number.isFinite(ua)||ua<0||ua>6)add("unify_context","warning","Missing or stale context integration report");
  else {
   for(const [lg,h] of Object.entries(u.leagues||{}))if(h.candidates>0)add("unify_availability_"+lg,h.injuryCaptured<h.candidates?"warning":"ok",h.injuryCaptured+"/"+h.candidates+" injury contexts captured; not confirmed lineups");
   if(u.availability?.lineup_unverified>0)add("unify_lineup_verification","warning",u.availability.lineup_unverified+" candidates lack confirmed lineup evidence");
   if(u.availability?.minutes_restriction_unverified>0)add("unify_minutes_verification","warning",u.availability.minutes_restriction_unverified+" candidates lack verified minutes restriction evidence");
   if(u.availability?.minutes_restriction_review_lead>0)add("unify_minutes_review_leads","collecting",u.availability.minutes_restriction_review_lead+" candidate-level injury-comment leads require independent verification; not confirmed limits");
   if(u.availability?.nfl_context_missing>0)add("unify_nfl_context","warning",u.availability.nfl_context_missing+" candidates without matched fresh secondary NFL role/injury context; primary workload does not verify snaps");
   if(u.leagues?.nfl?.candidates>0&&Number.isInteger(u.availability?.nfl_workload_captured)){
    const n=u.leagues.nfl.candidates,w=u.availability.nfl_workload_captured,none=u.availability.nfl_no_usage_evidence||0;
    add("unify_nfl_workload",w===n?"ok":"warning",w+"/"+n+" fresh ESPN historical workload captures; "+(u.availability.nfl_workload_only||0)+" primary-only; "+none+" without either evidence lane");
   }
   if(u.leagues?.nba?.candidates>0){
    const n=u.leagues.nba,contextOnly=n.environmentContextOnly||0;
    add("unify_environment",n.environmentEligible+contextOnly<n.candidates?"warning":"ok",n.environmentEligible+" scenario eligible + "+contextOnly+" context only / "+n.candidates+" NBA candidates; context-only markets have no scenario forecast");
   }
   add("unify_correlation","collecting",(u.correlation?.sharedScenarioPairs||0)+" shared scenario pairs; not validated joint prices");
  }
  const trace=feeds.integration,traceAge=(now-Date.parse(trace?.updated))/36e5;
  if(!trace||!Number.isFinite(traceAge)||traceAge<0||traceAge>6)add("unify_capture_freshness","warning","Missing or stale end-to-end capture trace");
  else for(const [lg,h] of Object.entries(trace.leagues||{})){
   if(!h.expectedFixtures)continue;
   const misses=["unmatchedFixtures","missingCandidateEvents","missingPricedEvents","weatherMissingEvents","weatherGradeConflictEvents"].filter(k=>h[k]>0);
   const valid=h.attempt==="captured"&&h.sourcePinned&&h.linesPinned&&!misses.length;
   add("unify_capture_"+lg,valid?"ok":"warning","Expected="+h.expectedFixtures+"; captured="+h.capturedEvents+"; "+(misses.map(k=>k+"="+h[k]).join(", ")||"no counted gaps")+"; attempt="+h.attempt+"; pinned="+(h.sourcePinned&&h.linesPinned));
  }
  const policy=assessFreshness(feeds.lines,feeds.usage,now);
  const games=Array.isArray(feeds.lines?.games)?feeds.lines.games:null;
  const upcoming=(games||[]).filter(g=>Date.parse(g.start)>now&&g.live!==true);
  const {age,limit}=policy;
  if(!games||feeds.lines?.bookmaker!=="hardrockbet"||!Number.isFinite(age)||age<0)add("hard_rock_freshness","error","Missing or invalid Hard Rock feed");
  else add("hard_rock_freshness",policy.stale?"warning":"ok","Last successful published pull "+age.toFixed(1)+"h ago; threshold "+limit+"h; not a live bookmaker timestamp");
  if(policy.reason)add("hard_rock_recovery",policy.budgetSafe?"review":"warning",policy.reason+"; "+(policy.budgetSafe?"eligible for watchdog recovery":"recovery blocked by budget reserve or invalid usage")+"; not proof a refresh occurred");
  const relevant=new Set(upcoming.map(g=>String(g.league||"").toLowerCase()));
  for(const lg of relevant){
   const a=(now-Date.parse(feeds.players?.[lg]?.generatedAt))/36e5;
   add("player_freshness_"+lg,!Number.isFinite(a)||a>6||a<-.1?"warning":"ok",Number.isFinite(a)?a.toFixed(1)+"h since player dataset build":"Dataset missing");
   const fixtures=upcoming.filter(g=>String(g.league||"").toLowerCase()===lg);
   if(lg==="nfl"){
    const p=nflFixtureIntegrity(feeds.players?.nfl,now);
    if(!p)add("nfl_player_fixture_integrity","warning","Fresh player data unavailable for independent fixture check");
    else if(p.misassigned.length)add("nfl_player_fixture_integrity","warning","Upcoming team has no correct player rows and later-event rows exist: "+JSON.stringify(p.misassigned)+"; verify current board before declaring live defect");
    else if(p.missing.length||p.ambiguous.length)add("nfl_player_fixture_integrity","warning","Player coverage missing or fixture ambiguous: "+JSON.stringify({missing:p.missing,ambiguous:p.ambiguous})+"; not proof of misassignment");
    else add("nfl_player_fixture_integrity",p.checked?"ok":"collecting",p.checked+" imminent teams checked for exact event and kickoff");
   }
   const coverage=slateAlignment(fixtures,feeds.players?.[lg],lg,now);
   if(!coverage)add("slate_alignment_"+lg,"warning","Prepared teams unavailable for fixture reconciliation");
   else{
    const {matched,notYetInWindow,missingInWindow,invalidFixture}=coverage;
    add("slate_alignment_"+lg,missingInWindow||invalidFixture?"warning":notYetInWindow?"collecting":"ok",
     "Matched="+matched+"; future outside build window="+notYetInWindow+"; missing in active window="+missingInWindow+"; invalid="+invalidFixture+"; exact event pair and start required");
   }
  }
  const usage=feeds.usage,month=new Date(now).toISOString().slice(0,7);
  if(usage?.month===month&&Number.isInteger(usage.calls))add("odds_budget",usage.calls>=240?"warning":"ok",usage.calls+"/240 internal monthly cap");
 }
 if(feeds?.watchdogEnabled)checks.push(...marketWatchdog(feeds.marketReliability,now,feeds.latestCandidates||[]));
 if(feeds?.watchdogEnabled){
  const w=unifiedWatchdog(feeds.latestCandidates||[]);
  const h=feeds.unifiedIntelligence,age=(now-Date.parse(h?.updated))/36e5;
  if(h&&(!Number.isFinite(age)||age<0||age>6))add("unified_capture_freshness","warning","Unified shadow capture report stale or invalid");
  const quarantined=Object.entries(h?.coverage||{}).filter(([k])=>k.endsWith(":watchdog_quarantine")).reduce((n,[,v])=>n+(Number.isSafeInteger(v)&&v>0?v:0),0);
  if(quarantined)add("unified_capture_quarantine","warning",quarantined+" current observations rejected by Watchdog; inspect capture diagnostics");
  add("unified_forecast_integrity",w.invalid?"warning":w.checked?"ok":"collecting",w.invalid?w.invalid+" invalid unified shadow records: "+JSON.stringify(w.issues):w.checked?w.checked+" first observations inspected; "+w.eligible+" eligible, "+w.excluded+" excluded; not accuracy validation":"Awaiting first prospective unified forecasts");
 }
 // The optional research report must not interrupt ordinary live grading.
 if(outcomes["project-65"]!==undefined||feeds?.project65Enabled){
  const r=inputs["project-65"],age=(now-Date.parse(r?.updated))/36e5,u=r?.unifiedIntelligence;
  if(outcomes["project-65"]&&outcomes["project-65"]!=="success")add("project65_report","warning","Research workflow step "+outcomes["project-65"]);
  else if(!Number.isFinite(age)||age<-.1||age>24||r?.mode!=="shadow_only"||u?.mode!=="shadow_only"||!["nba","nfl"].every(lg=>Number.isSafeInteger(u.byLeague?.[lg]?.n)&&u.byLeague[lg].n>=0))add("project65_report","warning","Missing, invalid or stale Project 65 research report");
  else {
   const n=u.byLeague.nba.n+u.byLeague.nfl.n;
   add("project65_report",n?"ok":"collecting",n+" verified paired unified results; research only, no automatic promotion");
   for(const lg of ["nba","nfl"]){
    const x=u.byLeague[lg];
    if(x.n>=200&&Number.isFinite(x.eventWeightedImprovement)&&x.eventWeightedImprovement<0)add("project65_"+lg,"warning","Unified challenger underperforms baseline in event-weighted Brier; manual review, no production change");
   }
  }
 }
 const l=inputs["evolution-learning"];
 if(l?.byLeague)for(const [lg,r] of Object.entries(l.byLeague))add("learning_"+lg,r.holdout?.status==="manual_review_candidate"?"review":r.holdout?.status==="not_qualified"?"warning":"collecting",r.holdout?.status||"No holdout");
 const market=inputs["evolution-market"]?.all;
 if(market?.n>=200&&market.days>=14&&market.weights?.["0"]?.events>=30){
  const base=market.weights["0.5"]?.eventWeightedBrier,reference=market.weights["0"]?.eventWeightedBrier;
  if(Number.isFinite(base)&&Number.isFinite(reference)&&base-reference>.01)add("market_baseline","warning","Historical event-weighted loss exceeds market baseline by more than 0.01; review, not an automatic model change");
 }
 return{version:1,updated:new Date(now).toISOString(),status:checks.some(x=>x.status==="error")?"error":checks.some(x=>x.status==="warning")?"warning":"ok",checks,limitations:["Freshness checks run at existing grading cadence, not continuously.","Coverage and accuracy warnings are diagnostic only, not proof of drift.","No new paid calls or model changes."]};
}
export function main(root=process.cwd()){
 const inputs={};for(const name of reports){try{inputs[name]=JSON.parse(fs.readFileSync(path.join(root,"brain",name+".json"),"utf8"))}catch{}}
 const outcomes=Object.fromEntries(reports.map(n=>[n,process.env["SENTINEL_"+n.toUpperCase().replaceAll("-","_")]]));
 outcomes["project-65"]=process.env.SENTINEL_PROJECT_65;
 const read=f=>{try{return JSON.parse(fs.readFileSync(path.join(root,f),"utf8"))}catch{return null}};
 const feeds={unifyContext:read("picks-log/unify-context-health.json"),integration:read("picks-log/integration-health.json"),lines:read("lines.json"),usage:read("usage.json"),players:Object.fromEntries(["nba","nfl","nhl","mlb"].map(lg=>[lg,read("player-data/"+lg+".json")]))};
 // Existing snapshots only; no provider requests or changes to live picks.
 const now=Date.now(),logDir=path.join(root,"picks-log"),latestCandidates=[];
 for(const f of fs.existsSync(logDir)?fs.readdirSync(logDir).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)&&Date.parse(f.slice(0,10))>=now-2*864e5).sort():[]){
  const data=read("picks-log/"+f);if(data?.picks)latestCandidates.push(...Object.values(data.picks));
 }
 inputs["project-65"]=read("brain/project-65.json");feeds.project65Enabled=true;
 feeds.unifiedIntelligence=read("picks-log/unified-intelligence-health.json");feeds.watchdogEnabled=true;feeds.marketReliability=read("brain/market-reliability.json");feeds.latestCandidates=latestCandidates;
 const result=assess(inputs,now,outcomes,feeds);
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","sentinel-health.json"),JSON.stringify(result,null,2)+"\n");
 for(const c of result.checks)if(c.status==="error"||c.status==="warning")console.log("::warning::"+c.name+": "+c.detail);
 console.log("Sentinel health: "+result.status);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
