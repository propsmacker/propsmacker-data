// First-snapshot performance audit; never modifies live picks or model weights.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function makeAudit() {
  const finite = x => typeof x === "number" && Number.isFinite(x);
  const rate = x => finite(x) && x >= 0 && x <= 1;
  const round = x => x == null ? null : Math.round(x * 10000) / 10000;
  const mean = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null;
  const brier = (rows, predict) => mean(rows.map(r => (predict(r)-r.y)**2));
  const clamp = x => Math.max(.01,Math.min(.99,x));
  function auditRow(p, result, day) {
    const f = p.first;
    if (!f || !rate(f.prob) || !finite(f.line)) return {skip:"invalidFirstSnapshot"};
    if (!(Date.parse(f.at) < Date.parse(p.time))) return {skip:"notPregame"};
    if (!result) return {skip:"pending"};
    if (result.r === "V" || result.r === "P") return {skip:result.r === "V" ? "void" : "push"};
    if (!["W","L"].includes(result.r) || !finite(result.v) || !["over","under","dd"].includes(p.dir)) return {skip:"invalidResult"};
    if (!(Date.parse(result.at) > Date.parse(p.time))) return {skip:"invalidGradeTime"};
    const v=result.v;
    if (p.dir === "dd" && ![0,1].includes(v)) return {skip:"invalidResult"};
    const y = p.dir === "dd" ? Number(v === 1) : Number(p.dir === "under" ? v < f.line : v > f.line);
    if ((p.dir !== "dd" && v === f.line) || (y ? "W" : "L") !== result.r || p.line !== f.line) return {skip:"lineOrGradeMismatch"};
    const features=p.features||{}, n=features.sampleSize, h=features.hit;
    const trend=Number.isInteger(n)&&n>0&&Number.isInteger(h)&&h>=0&&h<=n&&features.line===f.line?(h+1)/(n+2):null;
    return {day,league:p.lg||"unknown",stat:p.k||"unknown",event:p.eid?String(p.eid):null,prob:f.prob,y,trend,top:f.top===true};
  }
  function summarize(rows) {
    const matched=rows.filter(r=>r.trend!=null);
    return {n:rows.length,days:new Set(rows.map(r=>r.day)).size,events:new Set(rows.map(r=>r.event).filter(Boolean)).size,
      wins:rows.reduce((s,r)=>s+r.y,0),actual:round(mean(rows.map(r=>r.y))),predicted:round(mean(rows.map(r=>r.prob))),brier:round(brier(rows,r=>r.prob)),
      trendComparison:{n:matched.length,modelBrier:round(brier(matched,r=>r.prob)),trendOnlyBrier:round(brier(matched,r=>r.trend))}};
  }
  function shadow(rows) {
    const dates=[...new Set(rows.map(r=>r.day))].sort(), cut=Math.floor(dates.length*.7), trainDays=new Set(dates.slice(0,cut));
    const train=rows.filter(r=>trainDays.has(r.day)), test=rows.filter(r=>!trainDays.has(r.day));
    const counts={train:train.length,test:test.length,trainDays:cut,testDays:dates.length-cut,trainEvents:new Set(train.map(r=>r.event).filter(Boolean)).size,testEvents:new Set(test.map(r=>r.event).filter(Boolean)).size};
    if(train.length<200||test.length<100||cut<7||dates.length-cut<3||counts.trainEvents<30||counts.testEvents<15) return {...counts,status:"collecting_data"};
    const offset=train.reduce((s,r)=>s+r.y-r.prob,0)/(train.length+50);
    const baseline=brier(test,r=>r.prob),challenger=brier(test,r=>clamp(r.prob+offset));
    return {...counts,status:"shadow_only",offset:round(offset),baselineBrier:round(baseline),challengerBrier:round(challenger),improvement:round(baseline-challenger),holdoutStart:dates[cut],promotion:"manual_review_required"};
  }
  function buildAudit(entries, at=new Date().toISOString()) {
    const skips=Object.create(null),rows=[];
    for(const {pick,result,day} of entries){const r=auditRow(pick,result,day);if(r.skip)skips[r.skip]=(skips[r.skip]||0)+1;else rows.push(r);}
    const byLeague=Object.create(null),byStat=Object.create(null),byConfidence=Object.create(null);
    const group=(name,key,r)=>((name[key] ||= []).push(r));
    for(const r of rows){group(byLeague,r.league,r);group(byStat,r.league+":"+r.stat,r);const b=Math.min(9,Math.floor(r.prob*10))*10;group(byConfidence,b+"-"+(b+10)+"%",r);}
    const summary=g=>Object.fromEntries(Object.entries(g).sort().map(([k,v])=>[k,summarize(v)]));
    return {version:1,updated:at,logged:entries.length,excluded:skips,all:summarize(rows),firstSnapshotTop:summarize(rows.filter(r=>r.top)),byLeague:summary(byLeague),byStat:summary(byStat),byConfidence:summary(byConfidence),shadowByLeague:Object.fromEntries(Object.entries(byLeague).map(([k,v])=>[k,shadow(v)])),status:rows.length?"measurement_only":"awaiting_graded_results",limitations:["Grades inherited from existing ESPN grader; final event status is not independently verified.","Candidates can be correlated within games and players; counts are not independent evidence.","First recorded snapshot only; trend comparison is a smoothed historical hit rate, not a guaranteed probability.","Shadow results are exploratory. No scoring weights are changed."]};
  }
  return {auditRow,summarize,shadow,buildAudit};
}
export const {auditRow,summarize,shadow,buildAudit}=makeAudit();
const MODEL_START=process.env.MODEL_START||"2026-12-03";
export function main(root=process.cwd()) {
 const log=path.join(root,"picks-log"), results=path.join(root,"picks-results"), out=path.join(root,"brain");
 const entries=[];
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
   const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{};
   const rp=path.join(results,file);
   const graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
   // Shared report covers the new model only (fresh start MODEL_START); older picks stay in picks-log untouched.
   if(file.slice(0,10)<MODEL_START) continue;
   for(const [key,pick] of Object.entries(picks)) entries.push({pick,result:graded[key],day:file.slice(0,10)});
 }
 const report=buildAudit(entries);
 fs.mkdirSync(out,{recursive:true});
 const arch=path.join(out,"intelligence-archive-before-"+MODEL_START+".json"),cur=path.join(out,"intelligence.json");
 if(!fs.existsSync(arch)&&fs.existsSync(cur)) fs.copyFileSync(cur,arch); // keep the old report once
 fs.writeFileSync(path.join(out,"intelligence.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Intelligence audit: "+report.logged+" logged, "+report.all.n+" eligible settled candidates; "+report.status);
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) main();
