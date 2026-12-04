// Phase 4: prospective injury and role-risk research, no production scoring changes.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
function injuryCore(){
 const finite=x=>typeof x==="number"&&Number.isFinite(x),rate=x=>finite(x)&&x>=0&&x<=1,avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6;
 const imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
 function status(s){s=String(s||"").trim().toLowerCase();if(/^(out|injured reserve|injured list|suspended|inactive)$/.test(s))return "out";if(/^(questionable|doubtful|day[- ]to[- ]day|game[- ]time decision|probable)$/.test(s))return "uncertain";if(/^(active|available)$/.test(s))return "available";return "unknown";}
 function capture(c,d,at){
  const t=Date.parse(at),start=Date.parse(c.time),src=Date.parse(d?.generatedAt),inj=d?.INJ,injAt=inj?.t;
  if(!["nba","nfl","nhl","mlb"].includes(c.lg)||d?.league!==c.lg||c.model!=="sim10k-v2"||!(src<=t&&t<start)||t-src>12*36e5||!finite(injAt)||injAt>t||t-injAt>12*36e5||!inj.byTeam||typeof inj.byTeam!=="object")return null;
  const matches=(d.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live!==true);
  if(matches.length!==1)return null;
  const p=matches[0],team=p.t.name,report=inj.byTeam[team];
  // A missing team report is unknown, not proof of a clean bill of health.
  if(!Array.isArray(report))return null;
  const ids=report.filter(x=>String(x?.id||"")===String(c.pid)),names=report.filter(x=>String(x?.n||"").trim().toLowerCase()===String(p.n||"").trim().toLowerCase());
  const own=ids.length===1?status(ids[0].s):ids.length||names.length?"unknown":"not_listed";
  const teammates=report.filter(x=>String(x?.id||"")!==String(c.pid)&&String(x?.n||"").trim().toLowerCase()!==String(p.n||"").trim().toLowerCase());
  const absent=teammates.filter(x=>status(x.s)==="out"),uncertain=teammates.filter(x=>status(x.s)==="uncertain");
  const relevant=Array.isArray(p.t.outs)?p.t.outs.filter(o=>typeof o?.n==="string"&&absent.some(a=>a.n===o.n)&&finite(o.mins)&&o.mins>0):[];
  const dates=(p.g||[]).map(g=>Date.parse(g.d)).filter(v=>Number.isFinite(v)&&v<=src-12*36e5).sort((a,b)=>b-a);
  const latest=dates[0],gap=dates.length>=3?(src-latest)/864e5:null;
  // Long gaps are a return-to-play screening proxy, not an injury diagnosis.
  const longGap=gap!==null&&gap>=(c.lg==="nfl"?21:10);
  const risk=own==="out"||own==="uncertain"||own==="unknown"||longGap;
  const po=imp(c.features?.overOdds),pu=imp(c.features?.underOdds);
  const fair=po!==null&&pu!==null&&c.features?.hasBook===true&&c.features?.bookLineMatches===true&&["over","under"].includes(c.dir)?(c.dir==="under"?pu:po)/(po+pu):null;
  const challenger=risk&&fair!==null&&rate(c.prob)?round(.5*c.prob+.5*fair):null;
  return {version:1,source:"ESPN",sourceAt:new Date(injAt).toISOString(),capturedAt:at,ownStatus:own,teammatesOut:absent.length,teammatesUncertain:uncertain.length,rotationAbsences:relevant.length,rotationMinutes:round(relevant.reduce((s,o)=>s+o.mins,0)),daysSinceLastGame:round(gap),longGap,risk,probability:challenger,line:c.line,side:c.dir};
 }
 function validSnapshot(w,f,p){
  return w?.version===1&&w.source==="ESPN"&&w.capturedAt===f?.at&&Number.isFinite(Date.parse(w.sourceAt))&&Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=12*36e5&&Date.parse(f.at)<Date.parse(p.time)&&w.line===f.line&&w.side===p.dir;
 }
 function evaluate(entries){
  const coverage={logged:0,firstCaptured:0,lastCaptured:0,missingFirst:0,lateStatusChanges:0,lateTeammateCountChanges:0,rotationAbsenceFlags:0,longGapFlags:0,ownRiskFlags:0},rows=[],groups={},excluded={pending:0,invalid:0,notRiskOrUnpriced:0};
  for(const {pick:p,result:r,day} of entries){
   if(p?.model!=="sim10k-v2")continue;
   coverage.logged++;
   const f=p.first,l=p.last,w=f?.injuryContext,last=l?.injuryContext;
   const validFirst=validSnapshot(w,f,p),validLast=validSnapshot(last,l,p);
   if(validLast)coverage.lastCaptured++;
   if(!validFirst){coverage.missingFirst++;continue}
   coverage.firstCaptured++;
   groups[w.ownStatus]=(groups[w.ownStatus]||0)+1;
   if(w.rotationAbsences>0)coverage.rotationAbsenceFlags++;
   if(w.longGap)coverage.longGapFlags++;
   if(w.risk)coverage.ownRiskFlags++;
   if(validLast&&Date.parse(l.at)>Date.parse(f.at)){
    if(last.ownStatus!==w.ownStatus)coverage.lateStatusChanges++;
    if(last.teammatesOut!==w.teammatesOut||last.teammatesUncertain!==w.teammatesUncertain)coverage.lateTeammateCountChanges++;
   }
   if(!r||!["W","L"].includes(r.r)){excluded.pending++;continue}
   if(!w.risk||!rate(w.probability)){excluded.notRiskOrUnpriced++;continue}
   if(!rate(f.prob)||!finite(f.line)||f.line!==p.line||!finite(r.v)||r.v===f.line||!["over","under"].includes(p.dir)||!(Date.parse(p.time)<Date.parse(r.at))){excluded.invalid++;continue}
   const y=Number(p.dir==="over"?r.v>f.line:r.v<f.line);
   if((y?"W":"L")!==r.r){excluded.invalid++;continue}
   rows.push({league:p.lg,event:String(p.eid),day,base:(f.prob-y)**2,shadow:(w.probability-y)**2});
  }
  function summary(rs){const days=new Set(rs.map(r=>r.day)),events=new Set(rs.map(r=>r.league+":"+r.event));return{n:rs.length,days:days.size,events:events.size,baselineBrier:round(avg(rs.map(r=>r.base))),challengerBrier:round(avg(rs.map(r=>r.shadow))),improvement:round(avg(rs.map(r=>r.base-r.shadow))),status:rs.length>=200&&days.size>=14&&events.size>=30?"manual_review_required":"collecting_data"}}
  return{version:1,mode:"shadow_only",coverage,ownStatusCounts:groups,all:summary(rows),byLeague:Object.fromEntries([...new Set(rows.map(r=>r.league))].sort().map(k=>[k,summary(rows.filter(r=>r.league===k))])),excluded,limitations:["ESPN team injury listings are not confirmed starting lineups or official minutes restrictions.","A missing team listing is unknown; not-listed is not confirmed healthy.","Injury feed timestamp is collection-run time, not original injury announcement time.","Long layoff is a screening proxy; schedule gaps can be unrelated to injury.","Rotation absence minutes are historical, not transferable minutes or causal teammate impact.","Only risk-flagged matched candidates are compared; late updates observed at existing refresh cadence; correlated outcomes and existing grading limit inference.","No automatic promotion or new paid API requests."]};
 }
 return {capture,evaluate};
}
export const {capture,evaluate}=injuryCore();
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});}
 const report={updated:new Date().toISOString(),...evaluate(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-injury.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution injury: "+report.coverage.firstCaptured+" first contexts; "+report.all.n+" paired settled candidates.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
