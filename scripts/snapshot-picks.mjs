// Brain part 1: the shared pick log.
// Opens the live Prop Smacker site in a headless browser, lets it score tonight's
// props exactly the way users see them, and saves EVERY scored candidate (not just
// the top picks) with all of its factors to picks-log/YYYY-MM-DD.json.
//
// Each candidate keeps:
//   first: the snapshot from the first time P$ saw it (line, odds, score, factors)
//   last:  the latest snapshot before the game starts (closing line + odds)
//   result: filled in later by the grader (Brain part 2)
//
// Usage: node scripts/snapshot-picks.mjs   (needs: npm i playwright && npx playwright install chromium)
import fs from "node:fs";
import path from "node:path";
import {feature as workloadFeature} from "./nfl-workload-shadow.mjs";
import {opportunity as evolutionOpportunity} from "./evolution-shadow.mjs";
import {capture as captureRole} from "./evolution-role.mjs";
import {captureNFL} from "./sport-engines.mjs";
import {captureUsage} from "./usage-intelligence.mjs";
import {captureUnified} from "./unified-intelligence.mjs";
import {auditUnified} from "./watchdog-unified.mjs";
import {capture as captureInjury} from "./evolution-injury.mjs";
import {capture as captureRedistribution} from "./evolution-redistribution.mjs";
import {capture as captureEnvironment} from "./evolution-environment.mjs";
import {audit as unifyAudit} from "./unify-context.mjs";
import {integrationCoverage} from "./unify-coverage.mjs";
import {coverage as weatherCoverage} from "./evolution-weather.mjs";
import {saveGamePicks} from "./evolution-games.mjs";
import {recordParlays} from "./parlay-shadow.mjs";

const SITE = process.env.SITE_URL || "https://propsmacker.netlify.app/";
const LEAGUES = (process.env.LEAGUES || "nba,nhl,nfl,mlb").split(",");
const OUT = path.join(process.cwd(), "picks-log");
const READY_TIMEOUT = 90_000;

export function etDate(iso) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(iso));
  const g = k => p.find(x => x.type === k).value;
  return g("year") + "-" + g("month") + "-" + g("day");
}
export const keyOf = c => [c.lg, c.eid, c.pid, c.k, c.dir].join("|");

// Dec 13-14, 2026: lines from an NFL game in progress were logged as picks for the same players' NEXT game.
// A Hard Rock-priced candidate is only logged if lines.json has this exact player line in a game that starts
// within 3 hours of the candidate's own game. No lines file (tests, outages) = no check.
export function fromOwnGame(c, lines) {
  if (!lines || !Array.isArray(lines.games)) return true;
  if (!c || c.dir === "dd" || c.features?.hasBook !== true || !c.hrName || !Number.isFinite(Number(c.line))) return true;
  const t = Date.parse(c.time), lg = String(c.lg || "").toUpperCase();
  return lines.games.some(g => g.league === lg && Math.abs(Date.parse(g.start) - t) <= 3 * 36e5 &&
    (g.props || []).some(p => p[2] === c.hrName && Number(p[1]) === Number(c.line)));
}

// Merge one snapshot into the day files (pure function, easy to test).
export function mergeSnapshot(days, candidates, at, lines = null) {
  let added = 0, updated = 0, rejected = 0;
  for (const c of candidates) {
    if (!c || !c.eid || !c.pid || !c.k || !c.time) continue;
    if (Date.parse(c.time) <= Date.parse(at)) continue; // never touch a game that has started
    if (!fromOwnGame(c, lines)) { rejected++; continue; } // line came from a different game
    const day = etDate(c.time);
    const file = (days[day] ||= { version: 1, date: day, picks: {} });
    const key = keyOf(c);
    const now = { at, line: c.line, price: c.price, overOdds: c.features?.overOdds ?? null, underOdds: c.features?.underOdds ?? null,
      // Audit each observation with its own inputs, independently of the immutable first record.
      ratingEvidence:{ratingPolicy:c.ratingPolicy,hit:c.features?.hit,sampleSize:c.features?.sampleSize,
        hasBook:c.features?.hasBook,bookLineMatches:c.features?.bookLineMatches,injured:c.features?.injured,
        simHits:c.simHits,fair:c.fair},
      ai: c.ai, prob: c.prob, edge: c.edge, top: !!c.top, rating: c.rating ?? null, researchOnly:c.features?.researchOnly===true,
       ...(c.features?.teammateGuard?{teammateGuard:c.features.teammateGuard}:{}), marketMove: c.features?.marketMove ?? null, positionDefense: c.features?.positionDefense ?? null, ...(c.usageIntelligence?{usageIntelligence:c.usageIntelligence}:{}), ...(c.unifyAvailability?{unifyAvailability:c.unifyAvailability}:{}), ...(c.unifyNFLContext?{unifyNFLContext:c.unifyNFLContext}:{}), ...(c.injuryContext?{injuryContext:c.injuryContext}:{}), ...(c.features?.weather?{weather:c.features.weather,weatherRisk:c.features.weatherRisk??null}:{}) };
    const rec = file.picks[key];
    if (!rec) {
      const { features, injuryContext, usageIntelligence, ...rest } = c;
      file.picks[key] = { ...rest, features, first: now, last: now, seen: 1, result: null };
      added++;
    } else {
      rec.last = now; rec.seen = (rec.seen || 1) + 1; rec.time = c.time;
      if (c.top) rec.everTop = true;
      updated++;
    }
    if (c.top) file.picks[key].everTop = true;
  }
  return { added, updated, rejected };
}

export function gridironCaptureHealth(days,all,at){
  const gridiron={version:1,mode:"shadow_only",updated:at,newCandidates:0,newForecasts:0,newUnavailable:0,existingCandidates:0,existingWithFirstForecast:0,existingNowEligible:0};
  const seenNFL=new Set();
  for(const c of all){
    if(c.lg!=="nfl"||!c.eid||!c.pid||!c.k||!(Date.parse(c.time)>Date.parse(at)))continue;
    const key=keyOf(c);if(seenNFL.has(key))continue;seenNFL.add(key);
    const rec=days[etDate(c.time)]?.picks?.[key];
    if(rec){gridiron.existingCandidates++;if(rec.gridironShadow)gridiron.existingWithFirstForecast++;else if(c.gridironShadow)gridiron.existingNowEligible++;}
    else{gridiron.newCandidates++;if(c.gridironShadow)gridiron.newForecasts++;else gridiron.newUnavailable++;}
  }
  return gridiron;
}

async function main() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  // Don't count the robot as a visitor in analytics.
  await page.route(/goatcounter|gc\.zgo\.at/, route => route.abort());
  // Pin the research browser to the exact checked-out published data revision.
  // Raw CDN caching can otherwise serve different revisions per sport.
  const sourceReads={};
  // The site's Pro paywall would hold the data until a member signs in. The research robot reads the
  // same files from this job's own checkout instead, so it needs no login and keeps working when the repo is private.
  await page.addInitScript(()=>{Object.defineProperty(window,'PS_PAYWALL',{configurable:false,get(){return false},set(){}});});
  await page.route(/^https:\/\/raw\.githubusercontent\.com\/propsmacker\/propsmacker-data\/main\/brain\/[a-z0-9-]+\.json(?:\?.*)?$/,async route=>{
    const name=new URL(route.request().url()).pathname.split("/main/")[1],file=path.join(process.cwd(),name);
    try{await route.fulfill({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*","cache-control":"no-store"},body:fs.readFileSync(file,"utf8")});}
    catch(e){await route.fulfill({status:404,headers:{"access-control-allow-origin":"*"},body:"{}"});}
  });
  await page.route(/^https:\/\/raw\.githubusercontent\.com\/propsmacker\/propsmacker-data\/main\/(?:player-data\/(?:nba|nfl|nhl|mlb)\.json|lines\.json)(?:\?.*)?$/,async route=>{
    const u=new URL(route.request().url()),name=u.pathname.split("/main/")[1],file=path.join(process.cwd(),name);
    try{
      const body=fs.readFileSync(file,"utf8"),d=JSON.parse(body),stamp=d.generatedAt||d.updated,age=Date.now()-Date.parse(stamp);
      if(!Number.isFinite(age)||age<0||age>(name==="lines.json"?9:12)*36e5)return route.continue();
      sourceReads[name]={at:stamp,teamHistories:Object.keys(d.gameHistory||{}).length};
      await route.fulfill({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*","cache-control":"no-store"},body});
    }catch(e){console.warn("Pinned snapshot input unavailable:",name,e.message);await route.continue();}
  });
  page.on("pageerror", e => console.warn("page error:", e.message));
  // Log existing weather requests' failure class without query strings or extra calls.
  const weatherHost=url=>{try{const u=new URL(url);return ["api.open-meteo.com","geocoding-api.open-meteo.com"].includes(u.hostname)?u.hostname:null}catch{return null}};
  page.on("requestfailed",r=>{const host=weatherHost(r.url());if(host)console.warn("Weather transport failure:",host,r.failure()?.errorText||"unknown")});
  page.on("response",r=>{const host=weatherHost(r.url());if(host&&r.status()>=400)console.warn("Weather HTTP failure:",host,r.status())});
  await page.goto(SITE, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForFunction(() => !!window.PropSmackerBrain, null, { timeout: 60_000 });

  // P$ jumps to whichever sport has games when it first loads; let that finish first
  // so it can't switch away from the league we pick below.
  await page.waitForFunction(() => window.PropSmackerBrain.ready(window.PropSmackerBrain.league()), null, { timeout: READY_TIMEOUT, polling: 1000 })
    .catch(() => console.log("Start-up league never finished loading; continuing anyway."));
  await page.waitForTimeout(2000);

  const all = [],attempts={},parlaySnapshots=[];
  for (const lg of LEAGUES) {
    let ok = false;
    for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
      await page.evaluate(l => document.querySelector('#tLeague .chip[data-l="' + l + '"]')?.click(), lg);
      try {
        await page.waitForFunction(l => window.PropSmackerBrain.ready(l), lg, { timeout: READY_TIMEOUT / 2, polling: 1000 });
        ok = true;
      } catch {}
    }
    if (!ok) { attempts[lg]="not_ready"; console.log(lg + ": not ready (no games or no Hard Rock lines right now) - skipped"); continue; }
    await page.waitForTimeout(1500); // let any last line updates settle
    const snap = await page.evaluate(() => window.PropSmackerBrain.snapshot());
    console.log(lg + ": " + snap.length + " candidates (" + snap.filter(x => x.top).length + " top picks)");
    attempts[lg]="captured";all.push(...snap);
    try{const p=await page.evaluate(()=>typeof window.PropSmackerBrain?.parlaySnapshot==="function"?window.PropSmackerBrain.parlaySnapshot():null);if(p)parlaySnapshots.push(p);}catch(e){console.warn("Parlay research hook unavailable:",e.message);}
  }
  // Keep game capture independent from prop timing and preserve first observations.
  const propAt=new Date().toISOString(),gameHealth={updated:propAt,leagues:{}};
  for(const lg of LEAGUES){
    try{
      const snap=await page.evaluate(async l=>{
        if(typeof window.PropSmackerBrain?.gameSnapshot!=="function")return {status:"hook_missing",picks:[]};
        return await Promise.race([window.PropSmackerBrain.gameSnapshot(l),new Promise(resolve=>setTimeout(()=>resolve({status:"timeout",picks:[]}),45000))]);
      },lg);
      const at=new Date().toISOString(),counts=saveGamePicks(process.cwd(),snap.picks||[],at);
      gameHealth.leagues[lg]={status:snap.status,...counts,returned:snap.picks?.length||0,diagnostics:snap.diagnostics||{}};
      console.log("Game capture "+lg+": "+JSON.stringify(gameHealth.leagues[lg]));
    }catch(e){gameHealth.leagues[lg]={status:"error",message:String(e.message).slice(0,150)}}
  }
  const gameDir=path.join(process.cwd(),"game-picks-log");
  fs.mkdirSync(gameDir,{recursive:true});gameHealth.updated=new Date().toISOString();gameHealth.sourceReads=sourceReads;
  fs.writeFileSync(path.join(gameDir,"health.json"),JSON.stringify(gameHealth,null,2)+"\n");
  await browser.close();
  // Conservative capture timestamp: after all league snapshots have been obtained.
  const at = propAt;
  fs.mkdirSync(OUT,{recursive:true});
  const read=f=>{try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch{return null}};
  // Save first observations only; use per-hook capture time to avoid later league delays.
  try{
    const ledger=read("picks-log/parlay-shadow.json")||{},reliability=read("brain/market-reliability.json");
    let added=0;for(const p of parlaySnapshots)added+=recordParlays(ledger,[p],reliability,p.at);
    if(added)fs.writeFileSync(path.join(OUT,"parlay-shadow.json"),JSON.stringify(ledger,null,2)+"\n");
    fs.writeFileSync(path.join(OUT,"parlay-capture-health.json"),JSON.stringify({version:1,updated:at,mode:"shadow_only",capturedLeagues:parlaySnapshots.map(p=>p.league),newSportDays:added,storedSportDays:Object.keys(ledger).length},null,2)+"\n");
    console.log("Parlay research snapshots: "+parlaySnapshots.length+"; new sport-days: "+added);
  }catch(e){console.warn("Parlay research capture unavailable:",e.message);}
  const lines=read("lines.json");
  const trace=integrationCoverage({candidates:all.filter(c=>fromOwnGame(c,lines)),lines,players:Object.fromEntries(["nba","nfl","nhl","mlb"].map(lg=>[lg,read("player-data/"+lg+".json")])),sourceReads,attempts,at});
  fs.writeFileSync(path.join(OUT,"integration-health.json"),JSON.stringify(trace,null,2)+"\n");
  fs.writeFileSync(path.join(OUT,"weather-health.json"),JSON.stringify(weatherCoverage(all,at),null,2)+"\n");

  const days = {};
  for (const day of new Set(all.map(c => etDate(c.time)))) {
    const f = path.join(OUT, day + ".json");
    days[day] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : undefined;
    if (!days[day]) delete days[day];
  }
  // Only attach prospective features to newly created first snapshots.
  let nflData=null;
  try{nflData=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data","nfl.json"),"utf8"))}catch{}
  if(nflData)for(const c of all){if(c.lg!=="nfl")continue;const w=workloadFeature(c,nflData,at);if(w)c.workloadShadow=w;const g=captureNFL(c,nflData,at);if(g)c.gridironShadow=g;}
  // Prospective only: use a timestamped dataset and save features on new records.
  for(const lg of ["nba","nhl"]){
    let dataset;
    try{dataset=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data",lg+".json"),"utf8"))}catch{continue}
    for(const c of all){if(c.lg!==lg||c.model!=="sim10k-v2")continue;const w=evolutionOpportunity(c,dataset,at);if(w)c.evolutionOpportunity=w;}
  }
  fs.writeFileSync(path.join(OUT,"gridiron-capture-health.json"),JSON.stringify(gridironCaptureHealth(days,all,at),null,2)+"\n");
  // Never backfill a first snapshot. Missing or incompatible data yields no challenger prediction.
  for(const lg of ["nba","nfl","nhl"]){
    let dataset;
    try{dataset=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data",lg+".json"),"utf8"))}catch{continue}
    for(const c of all){if(c.lg!==lg)continue;const w=captureRole(c,dataset,at);if(w)c.evolutionRole=w;}
  }
  // Descriptive usage evidence only; retain first and latest observations separately.
  for(const c of all){if(c.lg==="nba"||c.lg==="nfl")c.usageIntelligence=captureUsage(c,read("player-data/"+c.lg+".json"),at);}
  // Capture injury context for first and latest observations; never amend old first snapshots.
  for(const lg of ["nba","nfl","nhl","mlb"]){
    let dataset;
    try{dataset=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data",lg+".json"),"utf8"))}catch{continue}
    for(const c of all){if(c.lg!==lg)continue;const w=captureInjury(c,dataset,at);if(w)c.injuryContext=w;}
  }
  // Capture only prospectively; mergeSnapshot preserves the original first forecast.
  try{
    const d=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data","nba.json"),"utf8"));
    const h=JSON.parse(fs.readFileSync(path.join(process.cwd(),"brain","redistribution-history.json"),"utf8"));
    for(const c of all){if(c.lg!=="nba")continue;const w=captureRedistribution(c,d,h,at);if(w)c.evolutionRedistribution=w;}
  }catch(e){console.warn("Redistribution context unavailable:",e.message);}
  // Shared game context is frozen at the first observation; no historical backfill.
  try{
    const d=JSON.parse(fs.readFileSync(path.join(process.cwd(),"player-data","nba.json"),"utf8"));
    for(const c of all){if(c.lg!=="nba")continue;const w=captureEnvironment(c,d,at);if(w)c.evolutionEnvironment=w;}
  }catch(e){console.warn("Game environment context unavailable:",e.message);}
  const unified=unifyAudit(all,read("brain/nfl-player-context.json"),at,Object.fromEntries(["nba","nfl","nhl","mlb"].map(lg=>[lg,read("player-data/"+lg+".json")])),read("config/reviewed-availability.json"));
  fs.writeFileSync(path.join(OUT,"unify-context-health.json"),JSON.stringify(unified,null,2)+"\n");
  const unifiedDatasets={nba:read("player-data/nba.json"),nfl:read("player-data/nfl.json")};
  const unifiedHistories={nba:read("brain/redistribution-history.json"),nfl:read("brain/nfl-share-history.json")};
  const unifiedCoverage={};
  for(const c of all){if(c.lg!=="nba"&&c.lg!=="nfl")continue;let w=captureUnified(c,unifiedDatasets[c.lg],unifiedHistories[c.lg],at);const audit=auditUnified(c,w,{at,line:c.line,price:c.price,overOdds:c.features?.overOdds,underOdds:c.features?.underOdds,unifyAvailability:c.unifyAvailability});if(audit.status==="error"){const {probability,...evidence}=w;w={...evidence,reason:"watchdog_quarantine",watchdogFaults:audit.faults};}c.unifiedShadow=w;const k=c.lg+":"+w.reason;unifiedCoverage[k]=(unifiedCoverage[k]||0)+1;}
  fs.writeFileSync(path.join(OUT,"unified-intelligence-health.json"),JSON.stringify({version:1,mode:"shadow_only",updated:at,coverage:unifiedCoverage},null,2)+"\n");
  const { added, updated, rejected } = mergeSnapshot(days, all, at, lines);
  if (rejected) console.log("Skipped " + rejected + " candidates whose Hard Rock line came from a different game.");
  fs.mkdirSync(OUT, { recursive: true });
  for (const [day, data] of Object.entries(days)) {
    data.updated = at;
    fs.writeFileSync(path.join(OUT, day + ".json"), JSON.stringify(data));
  }
  console.log("Pick log: " + added + " new candidates, " + updated + " updated (latest line kept as closing line).");
  if (!all.length) console.log("No candidates captured this run.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) await main();
