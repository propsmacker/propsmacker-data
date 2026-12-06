// Prospective NFL weather research. No provider calls, no historical backfill, no live model changes.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {row as marketRow} from "./evolution-market.mjs";
import {verifiedResult} from "./grade-picks.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const round=x=>x===null?null:Math.round(x*1e6)/1e6;
const clamp=x=>Math.max(.01,Math.min(.99,x));
const group=(a,key)=>{const m=new Map();for(const r of a){const k=key(r),g=m.get(k)||[];g.push(r);m.set(k,g)}return m};
const eventMean=(rows,fn)=>avg([...group(rows,r=>r.event).values()].map(g=>avg(g.map(fn))));
export function weatherClass(w,decisionAt,kickoff){
 if(!w)return "not_captured";
 if(!(Number.isFinite(decisionAt)&&decisionAt<kickoff))return "invalid";
 if(w.status==="indoor")return "indoor_reported";
 if(w.status!=="ok")return "unknown";
 if(w.source!=="Open-Meteo model"||w.location!=="city forecast"||w.live!==false||!finite(w.at)||w.at>decisionAt||decisionAt-w.at>20*60000)return "invalid";
 if(![w.w,w.gust,w.precip,w.snow,w.pp].every(finite)||w.w<0||w.gust<0||w.precip<0||w.snow<0||w.pp<0||w.pp>100||typeof w.thunder!=="boolean")return "invalid";
 if(w.thunder||w.gust>=35||w.w>=25||w.precip>=4)return "severe_forecast";
 if(w.snow>0)return "snow_forecast";
 if(w.w>=15||w.gust>=25)return "wind_forecast";
 if(w.precip>=.5||w.pp>=60)return "rain_forecast";
 return "other_outdoor";
}
export function coverage(candidates,at){
 const stamp=Date.parse(at),records=candidates.filter(c=>c?.lg==="nfl"&&Date.parse(c.time)>stamp),events=group(records,c=>String(c.eid)),counts={};
 for(const a of events.values()){
  const classes=new Set(a.map(c=>weatherClass(c.features?.weather,stamp,Date.parse(c.time))));
  const status=classes.size===1?[...classes][0]:"inconsistent";
  counts[status]=(counts[status]||0)+1;
 }
 return {updated:at,candidates:records.length,events:events.size,classes:counts,scope:"captured pregame NFL candidate events only"};
}
function measure(rows){
 return {n:rows.length,events:group(rows,r=>r.event).size,days:group(rows,r=>r.day).size,
  meanProbability:round(eventMean(rows,r=>r.baseline)),actual:round(eventMean(rows,r=>r.y)),
  bias:round(eventMean(rows,r=>r.y-r.baseline)),brier:round(eventMean(rows,r=>(r.baseline-r.y)**2))};
}
function walk(rows){
 const days=[...group(rows,r=>r.day).keys()].sort(),out=[];
 for(const day of days){
  const hold=rows.filter(r=>r.day===day),cutoff=Math.min(...hold.map(r=>r.decisionAt));
  const train=rows.filter(r=>r.day<day&&r.gradedAt<cutoff);
  // Train separately by weather regime and market; equal game weighting and shrinkage.
  const n=group(train,r=>r.event).size;
  if(train.length<100||n<20||group(train,r=>r.day).size<7)continue;
  const residual=eventMean(train,r=>(r.y-r.baseline)*r.sign);
  const offset=Math.max(-.08,Math.min(.08,residual*n/(n+30)));
  for(const r of hold)out.push({...r,challenger:clamp(r.baseline+r.sign*offset)});
 }
 const m=measure(out),base=eventMean(out,r=>(r.baseline-r.y)**2),challenger=eventMean(out,r=>(r.challenger-r.y)**2),market=eventMean(out,r=>(r.marketProb-r.y)**2);
 const enough=m.n>=200&&m.events>=30&&m.days>=14;
 return {...m,challengerBrier:round(challenger),marketBrier:round(market),improvement:round(base===null?null:base-challenger),status:!enough?"collecting_data":challenger<base&&challenger<market?"manual_review_candidate":"not_qualified"};
}
export function evaluate(entries,latest=null){
 const counts={},rows=[],skips={};
 const bump=(o,k)=>o[k]=(o[k]||0)+1;
 for(const {pick:p,result:r,day} of entries){
  if(p?.lg!=="nfl"||p.model!=="sim10k-v2")continue;
  const cls=weatherClass(p.features?.weather,Date.parse(p.first?.at),Date.parse(p.time));bump(counts,cls);
  if(["unknown","invalid","not_captured"].includes(cls)){bump(skips,cls);continue}
  if(!verifiedResult(r)){bump(skips,"unverified_or_pending");continue}
  const m=marketRow(p,r,day);
  if(!m||m.y===null){bump(skips,"invalid_or_push");continue}
  rows.push({...m,cls,sign:p.dir==="over"?1:-1});
 }
 const byMarketWeather=Object.fromEntries([...group(rows,r=>r.market+"|"+r.cls)].map(([k,a])=>[k,{...measure(a),bySide:{over:measure(a.filter(r=>r.sign===1)),under:measure(a.filter(r=>r.sign===-1))},holdout:walk(a)}]));
 return {version:1,mode:"shadow_only",coverage:counts,latestSnapshot:latest,excluded:skips,all:measure(rows),byMarketWeather,promotion:"manual_review_only",limitations:["Only frozen pregame first snapshots with modeled city forecasts or reported indoor venues, not observed field conditions.","Weather regimes use provisional cutoffs and prioritization; associations are not causal and may reflect team or market selection.","Signed offsets are exploratory, estimated on earlier already-settled dates, evaluated against baseline and Hard Rock no-vig market, grouped by event.","Small sample thresholds are minimum review gates, not proof of reliability. No automatic promotion, no new provider requests, no retroactive scoring."]};
}
export function main(root=process.cwd()){
 const log=path.join(root,"picks-log"),results=path.join(root,"picks-results"),entries=[];
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
  const p=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),g=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
  for(const [key,pick] of Object.entries(p))entries.push({pick,result:g[key],day:file.slice(0,10)});
 }
 let latest=null;try{latest=JSON.parse(fs.readFileSync(path.join(log,"weather-health.json"),"utf8"))}catch{}
 const report={updated:new Date().toISOString(),...evaluate(entries,latest)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-weather.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution weather: "+report.all.n+" verified settled candidates; shadow only");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
