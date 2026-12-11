// One-request, owner-triggered connectivity check; never modifies lines.json.
import fs from "node:fs";
import { benchmarkBudget } from "./pinnacle-benchmark.mjs";
const read = p => JSON.parse(fs.readFileSync(p,"utf8"));
const now = new Date(), month=now.toISOString().slice(0,7), cap=240;
const key=process.env.ODDSPAPI_KEY?.trim();
const usage=read("usage.json");
if(usage.month!==month){usage.month=month;usage.calls=0;}
if(!key || !Number.isInteger(usage.calls) || usage.calls<0) throw Error("Missing key or invalid usage ledger");
if(!benchmarkBudget(usage.calls,cap,now)){console.log("SKIPPED: Hard Rock monthly reserve protected.");process.exit(0);}
const hr=read("lines.json"), leagues=read("tournaments.json");
if(!["hardrockbet","hardrockbet_fl"].includes(hr.bookmaker)) throw Error("Unverified primary feed");
const future=hr.games.filter(g=>!g.live && Date.parse(g.start)>+now);
const ids=leagues.filter(l=>l.id!=null&&future.some(g=>g.league===l.league)).slice(0,3).map(l=>l.id);
if(!ids.length){console.log("SKIPPED: no upcoming primary-feed games.");process.exit(0);}
const url=new URL("https://api.oddspapi.io/v4/odds-by-tournaments");
url.search=new URLSearchParams({apiKey:key,bookmaker:"pinnacle",tournamentIds:ids.join(","),oddsFormat:"american"});
// Persist accounting before requesting; the workflow saves it even on HTTP failure.
usage.calls++;fs.writeFileSync("usage.json",JSON.stringify(usage,null,2));
try {
 const res=await fetch(url,{signal:AbortSignal.timeout(30000)});
 if(!res.ok){console.log("Pinnacle request HTTP "+res.status);process.exitCode=1;}
 else {
  const fixtures=await res.json();
  if(!Array.isArray(fixtures)) throw Error("Unexpected response");
  const primary=new Map(future.map(g=>[g.id,g]));
  const selected=fixtures.filter(f=>f.statusId===0 && Date.parse(f.startTime)>+now && f.bookmakerOdds?.pinnacle?.bookmakerIsActive===true && f.bookmakerOdds.pinnacle.suspended!==true);
  const matched=selected.filter(f=>primary.has(f.fixtureId)&&Date.parse(primary.get(f.fixtureId).start)===Date.parse(f.startTime));
  const lookup=read("lookups.json").markets;
  let propMarkets=0,twoSidedPlayers=0;
  for(const f of matched)for(const [mid,m] of Object.entries(f.bookmakerOdds.pinnacle.markets||{})){
   const info=lookup[mid];if(!info?.prop||info.period!=="result"||m.marketActive!==true)continue;
   const sides=new Map();
   for(const [oid,o] of Object.entries(m.outcomes||{})){
    const side=info.outcomes?.[oid];if(!["Over","Under"].includes(side))continue;
    for(const [pid,p] of Object.entries(o.players||{}))if(pid!=="0"&&p.active===true&&p.playerName&&Number.isFinite(p.price)&&p.price>1){
     const pair=sides.get(pid)||new Set();pair.add(side);sides.set(pid,pair);
    }
   }
   const count=[...sides.values()].filter(s=>s.size===2).length;
   if(count){propMarkets++;twoSidedPlayers+=count;}
  }
  console.log("PINNACLE COVERAGE (research only): "+JSON.stringify({activeFutureFixtures:selected.length,matchingHardRockFixtures:matched.length,recognizedTwoSidedPropMarkets:propMarkets,twoSidedPlayerMarketPairs:twoSidedPlayers,hardRockFeedUpdated:hr.updated,monthlyCalls:usage.calls}));
  if(!selected.length) console.log("No active fixtures returned; coverage or entitlement not established.");
 }
} catch { console.log("Pinnacle check failed: network or response format. No primary feed changed.");process.exitCode=1; }
