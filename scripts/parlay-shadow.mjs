// Prospective, read-only comparison of exact rendered parlay sets against a fixed challenger.
// No production ranking, sportsbook settlement, provider requests, or historical reconstruction.
import fs from "node:fs";
import path from "node:path";
const finite=x=>typeof x==="number"&&Number.isFinite(x),rate=x=>finite(x)&&x>0&&x<1;
const validPrice=x=>Number.isInteger(x)&&Math.abs(x)>=100;
const identity=x=>[x.lg,x.eid,x.pid,x.k,x.dir].join("|");
const etDay=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const names=["Safest 2-leg","Best 3-leg","Best value","Hail Mary"];
const round=x=>Math.round(x*1e6)/1e6;
export function validLeg(x,lg,at){
 return !!x&&x.lg===lg&&/^\d+$/.test(x.eid)&&/^\d+$/.test(x.pid)&&typeof x.k==="string"&&x.k.length>0&&["over","under"].includes(x.dir)&&finite(x.line)&&rate(x.prob)&&validPrice(x.price)&&finite(x.ai)&&Date.parse(x.time)>Date.parse(at);
}
export function reliabilityFor(x,reliability,at){
 const a=Date.parse(reliability?.asOf),t=Date.parse(at);
 if(reliability?.mode!=="shadow_only"||!(a<=t&&t-a<=36*36e5))return null;
 const bucket=x.ai>=80?"strong":x.ai>=65?"good":null;
 const r=bucket&&reliability.byMarket?.[x.lg+":"+x.k]?.[bucket];
 if(!r||!Number.isInteger(r.n)||r.n<8||r.events<3||!finite(r.hitRate)||r.hitRate<0||r.hitRate>1)return null;
 return r;
}
export function quality(x,reliability,at){
 if(x.injured||x.trap||["high","unknown","severe"].includes(x.weatherRisk)||x.sample<8||x.price<-180||x.price>200||x.prob<.55||!Array.isArray(x.history)||x.history.length<8||!x.history.every(finite))return null;
 const h=x.history.filter(v=>v!==x.line);
 if(h.length<8)return null;
 const hits=h.filter(v=>x.dir==="over"?v>x.line:v<x.line).length;
 const recent=(hits+3)/(h.length+6);
 const r=reliabilityFor(x,reliability,at);
 // Flagged cohorts are held in this challenger only. Missing evidence is neutral.
 if(r?.status==="restriction_review")return null;
 const market=r?(r.hitRate*r.n+10)/(r.n+20):.5;
 return round(.55*x.prob+.25*recent+.20*market-(x.weatherRisk==="moderate"?.015:0));
}
function clean(x){return Object.fromEntries(["lg","eid","pid","name","k","dir","line","price","prob","ai","time"].map(k=>[k,x[k]]));}
function distinct(legs,maxGame=1){
 const players=new Set(),games=new Map();
 for(const x of legs){if(players.has(x.pid))return false;players.add(x.pid);games.set(x.eid,(games.get(x.eid)||0)+1);if(games.get(x.eid)>maxGame)return false;}
 return true;
}
function candidateSet(pool,n,reliability,at){
 // For each game, keep the highest quality candidates. Search bounded combinations
 // across distinct games and players; abstain rather than force a weak leg.
 const sorted=pool.map(x=>({x,q:quality(x,reliability,at)})).filter(z=>z.q!==null&&z.q>=.53).sort((a,b)=>b.q-a.q||identity(a.x).localeCompare(identity(b.x))).slice(0,40);
 let best=null,bestScore=-Infinity;
 function walk(i,legs,score){
  if(legs.length===n){if(score>bestScore){best=legs;bestScore=score;}return;}
  for(let j=i;j<sorted.length;j++){
   if(sorted.length-j<n-legs.length)break;
   const z=sorted[j];if(!distinct([...legs,z.x]))continue;
   walk(j+1,[...legs,z.x],score+Math.log(z.q));
  }
 }
 walk(0,[],0);return best?.map(clean)??null;
}
export function captureParlays(snapshot,reliability,at){
 const lg=snapshot?.league,stamp=Date.parse(snapshot?.at),now=Date.parse(at);
 if(snapshot?.version!==1||!["nba","nfl","nhl","mlb"].includes(lg)||!(stamp<=now&&now-stamp<=120000)||!Array.isArray(snapshot.pool)||!Array.isArray(snapshot.sets))return null;
 // Limit each daily comparison to games on the current Eastern date.
 const day=etDay(at),pool=snapshot.pool.filter(x=>validLeg(x,lg,at)&&etDay(x.time)===day);
 const byKey=new Map(pool.map(x=>[identity(x),x])),tickets=[];
 for(const s of snapshot.sets){
  if(!names.includes(s.name)||!Array.isArray(s.legs)||!s.legs.every(x=>validLeg(x,lg,at)&&byKey.has(identity(x))&&byKey.get(identity(x)).line===x.line&&byKey.get(identity(x)).price===x.price))continue;
  const n=s.legs.length;if(s.name==="Safest 2-leg"&&n!==2||s.name==="Best 3-leg"&&n!==3||s.name==="Best value"&&![2,3].includes(n)||s.name==="Hail Mary"&&(n<8||n>10))continue;
  if(!distinct(s.legs,s.name==="Hail Mary"?2:1))continue;
  const baseline=s.legs.map(clean);
  // No same-game joint probability or value claim; Hail Mary recorded descriptively only.
  const challenger=s.name==="Hail Mary"?null:candidateSet(pool,n,reliability,at);
  tickets.push({name:s.name,baseline,challenger,reason:challenger?null:s.name==="Hail Mary"?"dependency_research_required":"insufficient_eligible_legs"});
 }
 return {version:1,day,league:lg,capturedAt:at,sourceAt:snapshot.at,reliabilityAt:reliability?.asOf??null,pool:pool.length,tickets};
}
export function recordParlays(ledger,snapshots,reliability,at){
 let added=0;
 for(const snapshot of snapshots){
  const row=captureParlays(snapshot,reliability,at);if(!row||!row.tickets.length)continue;
  // First complete observation per sport/day; no resampling after outcomes.
  const key=row.day+"|"+row.league;if(!ledger[key]){ledger[key]=row;added++;}
 }
 return added;
}
export function ticketResult(legs,lookup,verified,capturedAt){
 if(!Array.isArray(legs)||!legs.length)return "missing";
 const states=[];
 for(const x of legs){
  const hit=lookup(x),p=hit?.pick,r=hit?.result;
  if(!p||identity(p)!==identity(x)||Date.parse(p.time)!==Date.parse(x.time)||!verified(r)||!(Date.parse(capturedAt)<Date.parse(x.time)&&Date.parse(r.at)>Date.parse(x.time)))return "pending";
  if(r.r==="V"){states.push("reduced");continue;}
  if(!finite(r.v)||!["W","L","P"].includes(r.r))return "pending";
  // Grade the captured ticket line using verified actual, never the older pick's W/L.
  states.push(r.v===x.line?"reduced":(x.dir==="over"?r.v>x.line:r.v<x.line)?"W":"L");
 }
 // Voids and pushes excluded from full-ticket comparison; no implied sportsbook payout.
 if(states.includes("reduced"))return "reduced";
 return states.includes("L")?"L":"W";
}
export function parlayReport(ledger,lookup,verified,at){
 const groups={};
 for(const row of Object.values(ledger))for(const t of row.tickets||[]){
  const key=row.league+":"+t.name,g=groups[key]||={captured:0,abstained:0,paired:0,baselineWins:0,challengerWins:0,baselineLosses:0,challengerLosses:0,pending:0,reduced:0,baselineOnly:{W:0,L:0,pending:0,reduced:0},days:[]};
  g.captured++;
  const b=ticketResult(t.baseline,lookup,verified,row.capturedAt);
  if(!t.challenger){g.abstained++;if(b in g.baselineOnly)g.baselineOnly[b]++;continue;}
  const c=ticketResult(t.challenger,lookup,verified,row.capturedAt);
  if(b==="pending"||c==="pending"){g.pending++;continue;}
  if(b==="reduced"||c==="reduced"){g.reduced++;continue;}
  if(!["W","L"].includes(b)||!["W","L"].includes(c))continue;
  g.paired++;g[b==="W"?"baselineWins":"baselineLosses"]++;g[c==="W"?"challengerWins":"challengerLosses"]++;if(!g.days.includes(row.day))g.days.push(row.day);
 }
 return {version:1,updated:at,mode:"shadow_only",promotion:"manual_only",groups:Object.fromEntries(Object.entries(groups).map(([k,g])=>[k,{...g,baselineHitRate:g.paired?round(g.baselineWins/g.paired):null,challengerHitRate:g.paired?round(g.challengerWins/g.paired):null,status:g.paired>=30&&g.days.length>=14?"manual_review_required":"collecting_data"}])),limitations:["Fixed experimental quality weights, not validated probabilities or production recommendations.","Exact first rendered baseline per sport and Eastern date; matched same-size full-ticket outcomes only. Abstentions and reduced tickets reported separately.","No joint price or payout estimation; same-game Hail Mary baseline descriptive only.","Only existing verified actuals; missing grades remain pending. No additional provider requests."]};
}
export function runParlayReport(root,verified,at){
 const read=f=>{try{return JSON.parse(fs.readFileSync(path.join(root,f),"utf8"))}catch{return null}};
 const ledger=read("picks-log/parlay-shadow.json")||{},cache=new Map();
 const lookup=x=>{const day=etDay(x.time);if(!cache.has(day))cache.set(day,{p:read("picks-log/"+day+".json")?.picks||{},r:read("picks-results/"+day+".json")?.results||{}});const a=cache.get(day),key=identity(x);return {pick:a.p[key],result:a.r[key]};};
 const report=parlayReport(ledger,lookup,verified,at);
 fs.writeFileSync(path.join(root,"brain","parlay-shadow.json"),JSON.stringify(report,null,2)+"\n");return report;
}
