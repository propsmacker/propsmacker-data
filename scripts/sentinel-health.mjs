// Read-only health report; no API calls, model changes or automatic promotion.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
const reports=["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning"];
export function assess(inputs,now=Date.now(),outcomes={}){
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
 const injury=inputs["evolution-injury"]?.coverage,role=inputs["evolution-role"];
 if(injury?.logged>0&&!injury.firstCaptured)add("injury_first_capture","collecting","No prospective first observations yet");
 if(role?.all?.n===0)add("role_validation","collecting","No settled paired role forecasts yet");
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
 const result=assess(inputs,Date.now(),outcomes);
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","sentinel-health.json"),JSON.stringify(result,null,2)+"\n");
 for(const c of result.checks)if(c.status==="error"||c.status==="warning")console.log("::warning::"+c.name+": "+c.detail);
 console.log("Sentinel health: "+result.status);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
