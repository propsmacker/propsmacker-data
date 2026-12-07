// P$ Evolution phase 2: prospective sport-specific opportunity challenger.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {exposureReport} from "./workload-validation.mjs";
import {sportAudit} from "./sport-engines.mjs";
function roleCore(){
 const finite=x=>typeof x==="number"&&Number.isFinite(x), nonneg=x=>finite(x)&&x>=0, rate=x=>nonneg(x)&&x<=1;
 const avg=a=>a.reduce((s,x)=>s+x,0)/a.length, round=x=>Math.round(x*1e6)/1e6;
 const defs={
  nba:{points:["shot_opportunities","empirical",n=>nonneg(n.fieldGoalsAttempted)&&nonneg(n.freeThrowsAttempted)?n.fieldGoalsAttempted+.44*n.freeThrowsAttempted:null,n=>n.points],threes:["three_point_attempts","binomial",n=>n.threePointFieldGoalsAttempted,n=>n["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]],totalRebounds:["minutes","empirical",n=>n.minutes,n=>n.totalRebounds],assists:["minutes","empirical",n=>n.minutes,n=>n.assists]},
  nfl:{passingYards:["passing_attempts","empirical",n=>n.passingAttempts,n=>n.passingYards],completions:["passing_attempts","binomial",n=>n.passingAttempts,n=>n.completions],receivingYards:["receiving_targets","empirical",n=>n.receivingTargets,n=>n.receivingYards],receptions:["receiving_targets","binomial",n=>n.receivingTargets,n=>n.receptions],rushingYards:["carries","empirical",n=>n.rushingAttempts,n=>n.rushingYards]},
  nhl:{goals:["shots_on_goal","binomial",n=>n.shotsTotal,n=>n.goals],shotsTotal:["time_on_ice","empirical",n=>n.minutes,n=>n.shotsTotal],assists:["time_on_ice","empirical",n=>n.minutes,n=>n.assists],points:["time_on_ice","empirical",n=>n.minutes,n=>n.points]}
 };
 const imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
 function probability(rows,dist,line,side){
  const total=rows.reduce((a,r)=>a+r.e,0);
  if(total<5)return null;
  const recent=avg(rows.slice(0,3).map(r=>r.e)),prior=avg(rows.slice(3).map(r=>r.e));
  const projected=.6*recent+.4*prior;
  const exposures=rows.map(r=>Math.max(0,r.e+projected-avg(rows.map(z=>z.e))));
  let win=0,loss=0;
  const count=(v,w)=>{if(v===line)return;if(side==="over"?v>line:v<line)win+=w;else loss+=w};
  if(dist==="binomial"){
   const p=(rows.reduce((a,r)=>a+r.y,0)+1)/(total+2);
   for(const e of exposures){
    const n=Math.max(0,Math.round(e));let mass=Math.pow(1-p,n);
    for(let k=0;k<=n;k++){count(k,mass);if(k<n)mass*=((n-k)/(k+1))*p/(1-p)}
   }
  }else{
   const base=rows.reduce((a,r)=>a+r.y,0)/total;
   // Empirical residuals preserve observed dispersion rather than imposing a universal count distribution.
   for(const e of exposures)for(const r of rows)count(Math.max(0,Math.round(base*e+(r.y-base*r.e))),1);
  }
  if(!(win+loss>0))return null;
  return {raw:round((win+1)/(win+loss+2)),projected:round(projected),recent:round(recent),prior:round(prior)};
 }
 function capture(c,dataset,at){
  const def=defs[c.lg]?.[c.k],t=Date.parse(at),source=Date.parse(dataset?.generatedAt),start=Date.parse(c.time);
  if(!def||dataset?.league!==c.lg||c.model!=="sim10k-v2"||!["over","under"].includes(c.dir)||!nonneg(c.line)||!rate(c.prob)||!Number.isFinite(source)||!(source<=t&&t<start)||t-source>24*36e5)return null;
  if(c.features?.hasBook!==true||c.features?.bookLineMatches!==true)return null;
  const po=imp(c.features.overOdds),pu=imp(c.features.underOdds);
  if(po===null||pu===null)return null;
  const players=(dataset.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live!==true);
  if(players.length!==1)return null;
  const p=players[0],games=(p.g||[]).filter(g=>Number.isFinite(Date.parse(g.d))&&Date.parse(g.d)<=source-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,12);
  if(games.length<8||new Set(games.map(g=>Date.parse(g.d))).size!==games.length)return null;
  const [metric,dist,exposure,outcome]=def,rows=games.map(g=>({e:exposure(g.n||{}),y:outcome(g.n||{})}));
  if(rows.some(r=>!nonneg(r.e)||r.e>150||!nonneg(r.y)||!Number.isInteger(r.y)||(r.e===0&&r.y!==0)||(dist==="binomial"&&(!Number.isInteger(r.e)||r.y>r.e))))return null;
  const forecast=probability(rows,dist,c.line,c.dir);if(!forecast)return null;
  const fair=(c.dir==="under"?pu:po)/(po+pu);
  return{version:1,source:"ESPN",sourceAt:dataset.generatedAt,capturedAt:at,metric,distribution:dist,n:rows.length,line:c.line,side:c.dir,rawProbability:forecast.raw,probability:round(.5*fair+.5*forecast.raw),projectedExposure:forecast.projected,recentExposure:forecast.recent,priorExposure:forecast.prior,teammateAbsenceCount:Array.isArray(p.t.outs)?p.t.outs.filter(o=>typeof o?.n==="string"&&o.n!==p.n).length:null};
 }
 function evaluate(entries){
  const rows=[],excluded={missing:0,pending:0,invalid:0};
  for(const {pick:p,result:r,day} of entries){
   if(p?.model!=="sim10k-v2"||!defs[p.lg]?.[p.k])continue;
   const f=p.first,w=p.evolutionRole;
   if(!w){excluded.missing++;continue}
   if(!r||!["W","L"].includes(r.r)){excluded.pending++;continue}
   const def=defs[p.lg][p.k];
   if(!f||w.version!==1||w.source!=="ESPN"||w.metric!==def[0]||w.distribution!==def[1]||!rate(w.probability)||!rate(f.prob)||!nonneg(f.line)||f.line!==p.line||f.line!==w.line||p.dir!==w.side||!["over","under"].includes(p.dir)||w.capturedAt!==f.at||!(Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=24*36e5&&Date.parse(f.at)<Date.parse(p.time)&&Date.parse(p.time)<Date.parse(r.at))||!nonneg(r.v)||r.v===f.line){excluded.invalid++;continue}
   const y=Number(p.dir==="over"?r.v>f.line:r.v<f.line);
   if((y?"W":"L")!==r.r){excluded.invalid++;continue}
   rows.push({league:p.lg,market:p.k,event:String(p.eid),day,base:(f.prob-y)**2,shadow:(w.probability-y)**2});
  }
  function summary(rs){
   const events=new Set(rs.map(r=>r.event)),days=new Set(rs.map(r=>r.day));
   return{n:rs.length,events:events.size,days:days.size,baselineBrier:rs.length?round(avg(rs.map(r=>r.base))):null,challengerBrier:rs.length?round(avg(rs.map(r=>r.shadow))):null,improvement:rs.length?round(avg(rs.map(r=>r.base-r.shadow))):null,status:rs.length>=200&&events.size>=30&&days.size>=14?"manual_review_required":"collecting_data"};
  }
  const group=key=>Object.fromEntries([...new Set(rows.map(key))].sort().map(k=>[k,summary(rows.filter(r=>key(r)===k))]));
  return{version:1,mode:"shadow_only",all:summary(rows),byLeague:group(r=>r.league),byMarket:group(r=>r.league+":"+r.market),excluded,limitations:["Prospective fixed challenger; no fitted calibration or automatic promotion.","Historical opportunities are proxies, not confirmed lineups or usage rates.","Existing grade quality and correlated outcomes limit inference.","MLB not enabled pending real data validation."]};
 }
 return{capture,evaluate};
}
export const {capture,evaluate}=roleCore();
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
 const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
 for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});
 }
 const report={updated:new Date().toISOString(),...evaluate(entries),workloadValidation:exposureReport(entries),sportEngines:sportAudit(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-role.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution role: "+report.all.n+" paired settled results; "+report.all.status);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
