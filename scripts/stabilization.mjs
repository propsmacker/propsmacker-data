// 30-day stabilization scorecard. Rebuilt by the grader after every run into brain/stabilization.json.
// Measures every day against the 65% target, using what users saw:
//   - the label on the card (Strong/Good/Lean), the first line/price shown, and Top Pick status
//   - verified W/L only (pushes and voids are not decisions); research-held markets left out
// Top Picks are the headline number for the 65% target. Strong/Good/Lean show whether the ratings
// keep their order (Strong > Good > Lean) on the current rating policy.
import {shownRating,original} from "./grade-picks.mjs";

export const TARGET=0.65;
export const STABILIZATION_START=process.env.STABILIZATION_START||"2026-12-15";
const DAYS=30;
const blank=()=>({W:0,L:0});
const done=b=>({W:b.W,L:b.L,n:b.W+b.L,hitRate:b.W+b.L?Math.round(1000*b.W/(b.W+b.L))/1000:null});
const etDay=iso=>{const d=new Date(iso);if(!Number.isFinite(d.getTime()))return null;
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day};

function tally(rows){
 const g={top:blank(),strong:blank(),good:blank(),lean:blank(),all:blank()};
 for(const x of rows){
  const k=x.win?"W":"L";g.all[k]++;
  if(x.top)g.top[k]++;
  g[x.rating.toLowerCase()]?.[k]!==undefined&&g[x.rating.toLowerCase()][k]++;
 }
 return Object.fromEntries(Object.entries(g).map(([n,b])=>[n,done(b)]));
}
// Order check needs a real sample: 100+ decisions in each tier being compared.
function order(t){
 const ok=(a,b)=>a.n>=100&&b.n>=100?(a.hitRate>b.hitRate?"holds":"broken"):"collecting";
 return{strongOverGood:ok(t.strong,t.good),goodOverLean:ok(t.good,t.lean),strongOverLean:ok(t.strong,t.lean)};
}
function status(top){
 if(top.n<100)return"collecting";
 return top.hitRate>=TARGET?"on_target":"below_target";
}

export function buildStabilization(pairs,nowMs=Date.now(),start=STABILIZATION_START){
 const rows=[];
 for(const [p,res] of pairs){
  if(res?.r!=="W"&&res?.r!=="L")continue;
  if(p.features?.researchOnly===true)continue;
  const f=original(p),day=etDay(p.time);if(!day)continue;
  rows.push({day,win:res.r==="W",top:f.top===true,rating:shownRating(p,f),policy:p.ratingPolicy||"before-agree-v1"});
 }
 const today=etDay(new Date(nowMs).toISOString());
 const since=rows.filter(x=>x.day>=start&&x.day<=today);
 const byDay={};for(const x of since)(byDay[x.day]||=[]).push(x);
 const days=Object.keys(byDay).sort().map(d=>({date:d,...tally(byDay[d])}));
 const lastN=n=>{const cut=etDay(new Date(nowMs-n*864e5).toISOString());return tally(since.filter(x=>x.day>cut))};
 const policies={};for(const x of rows)(policies[x.policy]||=[]).push(x);
 const policyRecord=Object.fromEntries(Object.entries(policies).map(([k,v])=>{const t=tally(v);return[k,{...t,order:order(t)}]}));
 const total=tally(since);
 const dayNumber=Math.floor((Date.parse(today)-Date.parse(start))/864e5)+1;
 return{
  version:1,updated:new Date(nowMs).toISOString(),target:TARGET,start,
  end:etDay(new Date(Date.parse(start+"T12:00:00Z")+(DAYS-1)*864e5).toISOString()),
  day:dayNumber>=1?Math.min(dayNumber,DAYS):0,
  note:"Top Picks are measured against the 65% target. Verified W/L at the first line/price users saw; card labels; research-held markets excluded. Status needs 100+ Top Pick decisions; tier order needs 100+ in each tier.",
  status:status(total.top),sinceStart:{...total,order:order(total)},last7:lastN(7),days,
  // The whole record since the model started, split by rating policy, so the current rules are judged on their own.
  byPolicy:policyRecord
 };
}
