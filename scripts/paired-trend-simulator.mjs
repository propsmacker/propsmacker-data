// Read-only paired trend proxy vs archived simulator, not an exact legacy replay.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {verifyEntry,POLICY} from "./project-65.mjs";
export const FREEZE="2026-12-08T05:00:00.000Z";
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
const round=x=>x===null?null:Math.round(x*1e6)/1e6;
export function trendProxy(p){
 const x=p?.features;
 if(!x||x.line!==p.first?.line||!Number.isInteger(x.hit)||!Number.isInteger(x.sampleSize)||x.sampleSize<8||x.hit<0||x.hit>x.sampleSize)return null;
 return (x.hit+1)/(x.sampleSize+2);
}
function summary(rows){
 const settled=rows.filter(r=>r.y!==null),models={};
 for(const k of ["trend","simulator","market"]){
  const selected=settled.filter(r=>r[k]>=.6),events=new Map();
  for(const r of settled){const key=r.league+"|"+r.event,a=events.get(key)||[];a.push((r[k]-r.y)**2);events.set(key,a);}
  models[k]={brier:round(mean(settled.map(r=>(r[k]-r.y)**2))),eventWeightedBrier:round(mean([...events.values()].map(mean))),meanProbability:round(mean(settled.map(r=>r[k]))),threshold60:{decisions:selected.length,wins:selected.filter(r=>r.y===1).length,hitRate:round(mean(selected.map(r=>r.y))),coverage:round(settled.length?selected.length/settled.length:null)}};
 }
 return {decisions:settled.length,pushes:rows.length-settled.length,days:new Set(settled.map(r=>r.day)).size,events:new Set(settled.map(r=>r.league+"|"+r.event)).size,actualHitRate:round(mean(settled.map(r=>r.y))),models,status:"manual_review_only"};
}
export function pairedAudit(entries){
 const excluded={},groups=new Map(),bump=k=>excluded[k]=(excluded[k]||0)+1;
 for(const {pick,result,day} of entries){
  const v=verifyEntry(pick,result,day);
  if(!v.row){bump(v.reason);continue;}
  const r=v.row,trend=trendProxy(pick);
  if(trend===null){bump("missing_matched_trend_features");continue;}
  const a=groups.get(r.identity)||[];a.push({...r,trend,simulator:r.baseline,market:r.marketProb});groups.set(r.identity,a);
 }
 const clean=[];
 for(const a of groups.values()){if(a.length!==1){for(const r of a)bump("duplicate_or_conflicting_market");}else clean.push(a[0]);}
 const section=rs=>({all:summary(rs),byLeague:Object.fromEntries(["nba","nfl","nhl","mlb"].map(lg=>[lg,summary(rs.filter(r=>r.league===lg))]))});
 const prospective=section(clean.filter(r=>r.decisionAt>=Date.parse(FREEZE))),n=prospective.all;
 return {version:1,mode:"shadow_only",freeze:FREEZE,policy:POLICY,retrospective:section(clean.filter(r=>r.decisionAt<Date.parse(FREEZE))),prospective,excluded,review:n.decisions>=POLICY.minDecisions&&n.days>=POLICY.minDays&&n.events>=POLICY.minEvents?"manual_review_required":"collecting_data",limitations:["Trend proxy is not the original engine; exact legacy replay remains unverified.","Only existing simulator-selected first-snapshot top candidates; cannot measure independent ranking or rejected candidates.","Same line, price, verified outcome for all probabilities; threshold cohorts differ, report coverage.","No promotion, provider requests or production writes."]};
}
export function main(root=process.cwd()){
 const entries=[],logs=path.join(root,"picks-log"),grades=path.join(root,"picks-results");
 for(const file of fs.readdirSync(logs).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()){
  const ps=JSON.parse(fs.readFileSync(path.join(logs,file),"utf8")).picks||{},rp=path.join(grades,file),rs=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
  for(const [key,pick] of Object.entries(ps))entries.push({pick,result:rs[key],day:file.slice(0,10)});
 }
 const report=pairedAudit(entries);console.log(JSON.stringify(report,null,2));return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
