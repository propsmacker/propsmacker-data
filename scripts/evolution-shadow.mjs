// P$ Evolution phase one: read-only opportunity and market benchmark.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
function evolutionCore(){
 const valid=x=>typeof x==="number"&&Number.isFinite(x), rate=x=>valid(x)&&x>=0&&x<=1, mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null, round=x=>x===null?null:Math.round(x*1e6)/1e6;
 const markets={nba:new Set(["points","totalRebounds","assists","threes","steals","blocks","pra","pr","pa","ra","turnovers"]),nhl:new Set(["shotsTotal","points","goals","assists"])};
 function opportunity(c,dataset,at){
  if(!markets[c.lg]?.has(c.k)||!["over","under"].includes(c.dir)||dataset?.league!==c.lg)return null;
  const t=Date.parse(at),d=Date.parse(dataset.generatedAt),start=Date.parse(c.time);
  if(!Number.isFinite(d)||!Number.isFinite(t)||!(d<=t&&t<start)||t-d>24*36e5)return null;
  const players=(dataset.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team);
  if(players.length!==1)return null;
  const rows=(players[0].g||[]).filter(g=>Number.isFinite(Date.parse(g.d))&&Date.parse(g.d)<=d-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,10);
  if(rows.length<8||new Set(rows.map(g=>Date.parse(g.d))).size!==rows.length)return null;
  const mins=rows.map(g=>g.n?.minutes);
  if(mins.some(m=>!valid(m)||m<=0||m>(c.lg==="nba"?70:75)))return null;
  const recent=mean(mins.slice(0,3)),prior=mean(mins.slice(3));
  if(prior<(c.lg==="nba"?10:5))return null;
  const relative=(recent-prior)/prior;
  return {version:1,source:"ESPN",sourceAt:dataset.generatedAt,capturedAt:at,metric:c.lg==="nba"?"minutes":"time_on_ice",recent:round(recent),prior:round(prior),recentN:3,priorN:mins.length-3,signal:relative>=.2?1:relative<=-.2?-1:0};
 }
 const implied=a=>valid(a)&&a!==0?(a<0?-a/(-a+100):100/(a+100)):null;
 function audit(entries){
  const skipped={},rows=[],quality={logged:0,missingTwoSidedOdds:0,missingBookMatch:0,smallSample:0,injuryFlag:0,trapFlag:0,invalidPregame:0};
  const skip=k=>{skipped[k]=(skipped[k]||0)+1};
  for(const {pick:p,result:r,day} of entries){
   if(p?.model!=="sim10k-v2")continue;
   quality.logged++;
   const f=p.first||{},x=p.features||{},po=implied(f.overOdds),pu=implied(f.underOdds);
   if(po===null||pu===null)quality.missingTwoSidedOdds++;
   if(x.hasBook!==true||x.bookLineMatches!==true)quality.missingBookMatch++;
   if(!Number.isInteger(x.sampleSize)||x.sampleSize<8)quality.smallSample++;
   if(x.injured===true)quality.injuryFlag++;
   if(Array.isArray(x.trap)&&x.trap.length)quality.trapFlag++;
   if(!(Date.parse(f.at)<Date.parse(p.time))){quality.invalidPregame++;skip("invalidPregame");continue}
   if(!r){skip("pending");continue}
   if(!["W","L"].includes(r.r)){skip(r.r==="P"?"push":r.r==="V"?"void":"invalidGrade");continue}
   if(!rate(f.prob)||!valid(f.line)||p.line!==f.line||!valid(r.v)||!["over","under","dd"].includes(p.dir)||!(Date.parse(p.time)<Date.parse(r.at))||r.v===f.line||(p.dir==="dd"&&![0,1].includes(r.v))){skip("invalidGrade");continue}
   const y=Number(p.dir==="under"?r.v<f.line:p.dir==="dd"?r.v===1:r.v>f.line);
   if((y?"W":"L")!==r.r){skip("gradeMismatch");continue}
   const market=po!==null&&pu!==null&&x.hasBook===true&&x.bookLineMatches===true?(p.dir==="under"?pu:po)/(pu+po):null;
   const w=p.evolutionOpportunity;
   const shadow=w?.version===1&&w.source==="ESPN"&&w.capturedAt===f.at&&Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=24*36e5&&[-1,0,1].includes(w.signal)&&markets[p.lg]?.has(p.k)&&["over","under"].includes(p.dir)?Math.max(.01,Math.min(.99,f.prob+.03*w.signal*(p.dir==="over"?1:-1))):null;
   rows.push({league:p.lg,stat:p.k,day,event:String(p.eid),y,prob:f.prob,market,shadow,active:shadow!==null&&w.signal!==0,top:f.top===true});
  }
  const summarize=(rs,key)=>{const q=rs.filter(r=>r[key]!==null);const base=mean(q.map(r=>(r.prob-r.y)**2)),chall=mean(q.map(r=>(r[key]-r.y)**2));return{n:q.length,days:new Set(q.map(r=>r.day)).size,events:new Set(q.map(r=>r.event)).size,baselineBrier:round(base),comparisonBrier:round(chall),improvement:round(base===null?null:base-chall)}};
  const section=rs=>({settled:rs.length,market:summarize(rs,"market"),opportunity:summarize(rs.filter(r=>r.active),"shadow")});
  const league=Object.fromEntries([...new Set(rows.map(r=>r.league))].sort().map(k=>[k,section(rows.filter(r=>r.league===k))]));
  return {version:1,mode:"shadow_only",model:"sim10k-v2",quality,excluded:skipped,all:section(rows),top:section(rows.filter(r=>r.top)),byLeague:league,promotion:"manual_review_required",limitations:["Market benchmark uses matched two-sided Hard Rock odds, not Pinnacle.","Opportunity experiment covers verified NBA and NHL time-on-field proxies; NFL has its separate workload experiment; MLB not yet validated.","Fixed experimental adjustment, not a fitted model. No production changes.","Correlated candidates and existing ESPN grades; no automatic promotion."]};
 }
 return {opportunity,audit};
}
export const {opportunity,audit}=evolutionCore();
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
 const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
 for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});
 }
 const report={updated:new Date().toISOString(),...audit(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution: "+report.all.settled+" eligible results; "+report.all.opportunity.n+" active opportunity comparisons.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
