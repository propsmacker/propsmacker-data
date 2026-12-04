// Phase 5: chronological sport-specific probability calibration research.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {row as marketRow} from "./evolution-market.mjs";
function learningCore(){
 const finite=x=>typeof x==="number"&&Number.isFinite(x),avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6,clamp=x=>Math.min(.99,Math.max(.01,x)),logit=p=>Math.log(clamp(p)/(1-clamp(p))),sigmoid=x=>1/(1+Math.exp(-x));
 const brier=(p,y)=>(p-y)**2, logloss=(p,y)=>-(y*Math.log(Math.max(1e-9,p))+(1-y)*Math.log(Math.max(1e-9,1-p)));
 const eventKey=r=>r.league+":"+r.event;
 function group(rows,key){const m=new Map();for(const r of rows){const k=key(r),a=m.get(k)||[];a.push(r);m.set(k,a)}return m;}
 function eventMean(rows,fn){return avg([...group(rows,eventKey).values()].map(a=>avg(a.map(fn))));}
 function calibration(p,intercept,slope){return clamp(sigmoid(intercept+slope*logit(p)));}
 function fit(rows){
  const groups=[...group(rows,eventKey).values()],grid=[];
  // Deliberately small, regularized calibration family, selected on historical event-weighted loss.
  for(const intercept of [-.4,-.2,0,.2,.4])for(const slope of [.5,.75,1,1.25]){
   const loss=avg(groups.map(a=>avg(a.map(r=>brier(calibration(r.baseline,intercept,slope),r.y)))));
   grid.push({intercept,slope,objective:loss+.005*(intercept**2+(slope-1)**2)});
  }
  return grid.sort((a,b)=>a.objective-b.objective||Math.abs(a.intercept)+Math.abs(a.slope-1)-Math.abs(b.intercept)-Math.abs(b.slope-1))[0];
 }
 function walk(rows){
  const days=[...new Set(rows.map(r=>r.day))].sort(),out=[];
  for(let i=14;i<days.length;i++){
   const test=rows.filter(r=>r.day===days[i]),cutoff=Math.min(...test.map(r=>r.decisionAt));
   const train=rows.filter(r=>r.day<days[i]&&r.gradedAt<cutoff);
   if(train.length<200||group(train,eventKey).size<30||new Set(train.map(r=>r.day)).size<14)continue;
   const {intercept,slope}=fit(train);
   for(const r of test)out.push({...r,challenger:calibration(r.baseline,intercept,slope),intercept,slope});
  }
  return out;
 }
 function dayBootstrap(rows,fn){
  const days=[...group(rows,r=>r.day).values()].map(a=>eventMean(a,fn));
  if(days.length<14)return null;
  let seed=87654321;
  function rng(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
  const draws=[];
  for(let i=0;i<2000;i++){let total=0;for(let j=0;j<days.length;j++)total+=days[Math.floor(rng()*days.length)];draws.push(total/days.length);}
  draws.sort((a,b)=>a-b);return {lower:round(draws[50]),upper:round(draws[1949]),dayWeightedImprovement:round(avg(days))};
 }
 function measure(rows){
  const n=rows.length,days=group(rows,r=>r.day).size,events=group(rows,eventKey).size;
  const delta=r=>brier(r.baseline,r.y)-brier(r.challenger,r.y),ldelta=r=>logloss(r.baseline,r.y)-logloss(r.challenger,r.y);
  const bi=eventMean(rows,delta),li=eventMean(rows,ldelta),interval=dayBootstrap(rows,delta),top=rows.filter(r=>r.top),marketDelta=eventMean(rows,r=>brier(r.marketProb,r.y)-brier(r.challenger,r.y));
  const enough=n>=300&&days>=14&&events>=50;
  const status=!enough?"collecting_data":bi>0&&li>0&&interval?.lower>0&&marketDelta>0?"manual_review_candidate":"not_qualified";
  return{n,days,events,eventWeightedBaselineBrier:round(eventMean(rows,r=>brier(r.baseline,r.y))),eventWeightedChallengerBrier:round(eventMean(rows,r=>brier(r.challenger,r.y))),eventWeightedBrierImprovement:round(bi),eventWeightedLogLossImprovement:round(li),eventWeightedImprovementVsMarket:round(marketDelta),dayBlockBootstrap95:interval,top:{n:top.length,eventWeightedBrierImprovement:round(eventMean(top,delta))},status};
 }
 function diagnostics(rows){
  const out={};
  for(const [name,a] of group(rows,r=>r.league+":"+r.market)){
   const n=a.length;
   out[name]={n,events:group(a,eventKey).size,meanProbability:round(avg(a.map(r=>r.baseline))),actual:round(avg(a.map(r=>r.y))),bias:round(avg(a.map(r=>r.baseline-r.y))),brier:round(avg(a.map(r=>brier(r.baseline,r.y))))};
  }
  return out;
 }
 function evaluate(rows){
  const byLeague={};for(const [lg,a] of group(rows,r=>r.league))byLeague[lg]={eligible:a.length,observedDays:group(a,r=>r.day).size,holdout:measure(walk(a))};
  return{version:1,mode:"shadow_only",eligible:rows.length,byLeague,diagnostics:diagnostics(rows),confidenceDiagnostics:Object.fromEntries([...group(rows,r=>r.league+":"+Math.min(9,Math.floor(r.baseline*10))*10+"-"+(Math.min(9,Math.floor(r.baseline*10))+1)*10+"%")].map(([k,a])=>[k,{n:a.length,events:group(a,eventKey).size,meanProbability:round(avg(a.map(r=>r.baseline))),actual:round(avg(a.map(r=>r.y))),brier:round(avg(a.map(r=>brier(r.baseline,r.y))))}])),flagDiagnostics:Object.fromEntries(["injured","trap","smallSample","longGap"].map(flag=>{const a=rows.filter(r=>r.flags?.[flag]===true);return [flag,{n:a.length,events:group(a,eventKey).size,bias:round(avg(a.map(r=>r.baseline-r.y))),brier:round(avg(a.map(r=>brier(r.baseline,r.y))))}]})),promotion:"manual_review_only",limitations:["Fixed calibration family and screening thresholds are research decisions, not proven optimal.","Only validated first-snapshot sim10k-v2 records with matched Hard Rock market odds and settled non-push outcomes.","Training uses only earlier event days and grades recorded before holdout decisions.","Day-block bootstrap is approximate; serial dependence, correlated candidates and grader quality limit inference.","No automatic production promotion or extra paid API requests."]};
 }
 return{calibration,fit,walk,measure,evaluate};
}
export const {calibration,fit,walk,measure,evaluate}=learningCore();
export function main(root=process.cwd()){
 const rows=[],excluded={pending:0,invalidOrUnsupported:0,push:0},log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
  const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
  for(const [key,pick] of Object.entries(picks)){
   if(pick?.model!=="sim10k-v2")continue;
   if(!graded[key]){excluded.pending++;continue}
   const r=marketRow(pick,graded[key],file.slice(0,10));if(!r){excluded.invalidOrUnsupported++;continue}if(r.y===null){excluded.push++;continue}rows.push({...r,flags:{injured:pick.features?.injured===true,trap:Array.isArray(pick.features?.trap)&&pick.features.trap.length>0,smallSample:Number.isInteger(pick.features?.sampleSize)&&pick.features.sampleSize<8,longGap:pick.first?.injuryContext?.longGap===true}});
  }
 }
 const report={updated:new Date().toISOString(),...evaluate(rows),excluded};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-learning.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution learning: "+report.eligible+" eligible; "+Object.values(report.byLeague).filter(x=>x.holdout.status==="manual_review_candidate").length+" sports eligible for manual review.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
