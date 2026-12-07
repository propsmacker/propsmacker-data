// Prospective NFL workload challenger. Does not change production probabilities.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
function workloadCore(){
 const finite=x=>typeof x==="number"&&Number.isFinite(x);
 const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
 const round=x=>Math.round(x*10000)/10000;
 const metrics={passingYards:["passingAttempts"],passingAttempts:["passingAttempts"],completions:["passingAttempts"],passingTouchdowns:["passingAttempts"],interceptions:["passingAttempts"],rushingYards:["rushingAttempts"],rushingAttempts:["rushingAttempts"],rushingTouchdowns:["rushingAttempts"],receivingYards:["receivingTargets"],receptions:["receivingTargets"],receivingTouchdowns:["receivingTargets"],rry:["rushingAttempts","receivingTargets"]};
 function feature(candidate,dataset,at){
  if(candidate.lg!=="nfl"||!metrics[candidate.k]||!["over","under"].includes(candidate.dir))return null;
  const t=Date.parse(at),generated=Date.parse(dataset?.generatedAt),start=Date.parse(candidate.time);
  if(!Number.isFinite(t)||!Number.isFinite(generated)||generated>t||t-generated>24*36e5||!(t<start))return null;
  const matches=(dataset.TP||[]).filter(p=>String(p.id)===String(candidate.pid)&&String(p.t?.eid)===String(candidate.eid)&&p.t?.ab===candidate.team&&Date.parse(p.t?.time)===start&&p.t?.live!==true);
  if(matches.length!==1)return null;
  const rows=(matches[0].g||[]).filter(g=>Number.isFinite(Date.parse(g.d))&&Date.parse(g.d)<=generated-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d));
  if(new Set(rows.map(g=>Date.parse(g.d))).size!==rows.length||rows.length<6)return null;
  const vals=rows.slice(0,8).map(g=>metrics[candidate.k].map(k=>g.n?.[k]));
  if(vals.some(a=>a.some(x=>!finite(x)||x<0)))return null;
  const values=vals.map(a=>a.reduce((s,x)=>s+x,0)),recent=avg(values.slice(0,3)),prior=avg(values.slice(3));
  if(prior<2)return null;
  const relative=(recent-prior)/prior;
  const signal=relative>=.2?1:relative<=-.2?-1:0;
  return {version:1,source:"ESPN",capturedAt:at,sourceAt:dataset.generatedAt,metric:metrics[candidate.k].join("+"),recent:round(recent),prior:round(prior),recentN:3,priorN:values.length-3,signal};
 }
 function evaluate(entries){
  const rows=[],excluded={missingSnapshot:0,ungraded:0,invalid:0};
  for(const {pick:p,result:r} of entries){
   if(p.lg!=="nfl")continue;
   const w=p.workloadShadow,f=p.first;
   if(!w||w.version!==1||w.source!=="ESPN"){excluded.missingSnapshot++;continue}
   if(!r||!["W","L"].includes(r.r)){excluded.ungraded++;continue}
   if(!f||!finite(f.prob)||f.prob<0||f.prob>1||!finite(f.line)||p.line!==f.line||!finite(r.v)||r.v===f.line||!["over","under"].includes(p.dir)||![-1,0,1].includes(w.signal)||w.capturedAt!==f.at||!(Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)<Date.parse(p.time)&&Date.parse(p.time)<Date.parse(r.at))){excluded.invalid++;continue}
   const y=Number(p.dir==="over"?r.v>f.line:r.v<f.line);
   if((y?"W":"L")!==r.r){excluded.invalid++;continue}
   const challenger=Math.max(.01,Math.min(.99,f.prob+.03*w.signal*(p.dir==="over"?1:-1)));
   rows.push({event:String(p.eid),week:Math.floor((Date.parse(p.time)-Date.UTC(1970,0,5))/6048e5),signal:w.signal,stat:p.k,baseline:(f.prob-y)**2,challenger:(challenger-y)**2});
  }
  const active=rows.filter(r=>r.signal!==0);
  function summary(rs){const events=new Set(rs.map(r=>r.event)),weeks=new Set(rs.map(r=>r.week));return {n:rs.length,events:events.size,weeks:weeks.size,baselineBrier:rs.length?round(avg(rs.map(r=>r.baseline))):null,challengerBrier:rs.length?round(avg(rs.map(r=>r.challenger))):null,improvement:rs.length?round(avg(rs.map(r=>r.baseline-r.challenger))):null};}
  const s=summary(active);
  return {version:1,mode:"shadow_only",rule:"Fixed +/- 3 percentage point adjustment when workload changes at least 20%; direction-aware.",all:summary(rows),active:s,byStat:Object.fromEntries([...new Set(active.map(r=>r.stat))].map(k=>[k,summary(active.filter(r=>r.stat===k))])),excluded,status:s.n>=100&&s.events>=15&&s.weeks>=3?"manual_review_required":"collecting_data",limitations:["Prospective ESPN workload only; BALLDONTLIE snap counts not yet integrated.","No historical backfill; no post-kickoff features.","Candidate outcomes within games and players are correlated.","Existing ESPN grader may misclassify outcomes; no automatic promotion."]};
 }
 return {feature,evaluate};
}
export const {feature,evaluate}=workloadCore();
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)):[]){
  const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file);
  const graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
  for(const [key,pick] of Object.entries(picks))if(pick.lg==="nfl")entries.push({pick,result:graded[key]});
 }
 const report={updated:new Date().toISOString(),...evaluate(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});
 fs.writeFileSync(path.join(root,"brain","nfl-workload-shadow.json"),JSON.stringify(report,null,2)+"\n");
 console.log("NFL workload shadow: "+report.active.n+" settled non-neutral candidates; "+report.status);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
