// NBA teammate availability research. Existing ESPN box-score and game-log data only.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {row as marketRow} from "./evolution-market.mjs";
import {verifiedResult} from "./grade-picks.mjs";
import {teamUsageEvidence} from "./nba-team-usage.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x),nonneg=x=>finite(x)&&x>=0,avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const id=x=>String(x??"");
const imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
const defs={points:{metric:"shot_opportunities",exposure:n=>nonneg(n.fieldGoalsAttempted)&&nonneg(n.freeThrowsAttempted)?n.fieldGoalsAttempted+.44*n.freeThrowsAttempted:null,outcome:n=>n.points},threes:{metric:"three_point_attempts",exposure:n=>n.threePointFieldGoalsAttempted,outcome:n=>n["threePointFieldGoalsMade-threePointFieldGoalsAttempted"]},totalRebounds:{metric:"minutes",exposure:n=>n.minutes,outcome:n=>n.totalRebounds},assists:{metric:"minutes",exposure:n=>n.minutes,outcome:n=>n.assists}};
function minutes(x){const s=String(x??"").trim();if(/^\d+(?:\.\d+)?$/.test(s))return +s;const m=s.match(/^(\d+):([0-5]\d)$/);return m?+m[1]+(+m[2])/60:null;}
export function recordBox(summary,teamId,eventId,gameTime,at=Date.now()){
 const e=id(eventId),t=id(teamId),date=Date.parse(gameTime),h=summary?.header,c=h?.competitions;
 if(!e||!t||!finite(date)||date>at-3*36e5||id(h?.id)!==e||!Array.isArray(c)||c.length!==1||id(c[0]?.id)!==e)return null;
 const status=c[0].status?.type;if(status?.completed!==true||status.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(status.name||""))return null;
 const teams=(summary.boxscore?.players||[]).filter(x=>id(x.team?.id)===t);if(teams.length!==1)return null;
 const categories=(teams[0].statistics||[]).filter(x=>Array.isArray(x.labels)&&x.labels.includes("MIN"));if(categories.length!==1)return null;
 const cat=categories[0],i=cat.labels.indexOf("MIN"),players={};
 for(const a of cat.athletes||[]){
  const pid=id(a.athlete?.id);if(!pid||a.didNotPlay===true||a.inactive===true)continue;
  const m=minutes(a.stats?.[i]);if(m===null)return null;if(!m)continue;
  if(Object.hasOwn(players,pid)||m>65)return null;players[pid]=m;
 }
 const values=Object.values(players),total=values.reduce((s,v)=>s+v,0);
 // Near-complete team minutes (48 regulation + increments of 5 overtime minutes).
 const expected=240+25*Math.max(0,Math.round((total-240)/25));
 if(values.length<5||values.length>18||expected>340||Math.abs(total-expected)>8)return null;
 const box={version:1,teamId:t,eventId:e,gameTime:new Date(date).toISOString(),t:at,players};
 const usage=teamUsageEvidence(summary,box);if(usage)box.usage=usage;
 return box;
}
export function capture(c,d,history,at){
 const def=defs[c.k],t=Date.parse(at),src=Date.parse(d?.generatedAt),start=Date.parse(c.time),inj=d?.INJ;
 const skip=reason=>({version:1,capturedAt:at,reason});
 if(c.lg!=="nba"||c.model!=="sim10k-v2"||!def)return null;
 if(d?.league!=="nba"||!(src<=t&&t<start)||t-src>12*36e5||!finite(inj?.t)||inj.t>t||t-inj.t>12*36e5||history?.version!==1||history.generatedAt!==d.generatedAt)return skip("stale_or_missing_context");
 if(!["over","under"].includes(c.dir)||!nonneg(c.line)||c.features?.hasBook!==true||c.features?.bookLineMatches!==true)return skip("unmatched_market");
 const o=imp(c.features.overOdds),u=imp(c.features.underOdds);if(o===null||u===null)return skip("unmatched_market");
 const ps=(d.TP||[]).filter(p=>id(p.id)===id(c.pid)&&id(p.t?.eid)===id(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live!==true);
 if(ps.length!==1)return skip("unmatched_player");
 const p=ps[0],report=inj.byTeam?.[p.t.name];
 if(!Array.isArray(report))return skip("no_team_injury_report");
 const own=report.filter(a=>id(a.id)===id(p.id)||String(a.n||"").toLowerCase()===String(p.n||"").toLowerCase());
 if(own.some(a=>! /^(available|active)$/i.test(String(a.s||"").trim())))return skip("own_availability_uncertain");
 const injured=report.filter(a=>id(a.id)&&id(a.id)!==id(p.id)&&/^out$/i.test(String(a.s||"").trim()));
 if(!injured.length)return skip("no_reported_out_teammate");
 const byEvent=new Map(),dups=new Set();
 for(const b of history.boxes||[]){
  const when=Date.parse(b.gameTime);
  if(b.version!==1||id(b.teamId)!==id(p.t.id)||!(b.t<=t&&when<=src-12*36e5&&when>=src-60*864e5)||!b.players||!Object.hasOwn(b.players,id(p.id)))continue;
  if(byEvent.has(id(b.eventId)))dups.add(id(b.eventId));else byEvent.set(id(b.eventId),b);
 }
 const rows=[],seen=new Set();
 for(const g of p.g||[]){
  const k=id(g.eid),box=byEvent.get(k),n=g.n||{};
  if(!k||!box||dups.has(k)||Date.parse(g.d)!==Date.parse(box.gameTime)||!nonneg(n.minutes)||Math.abs(n.minutes-box.players[id(p.id)])>1.1)continue;
  if(seen.has(k))return skip("duplicate_history");seen.add(k);
  const exposure=def.exposure(n),value=def.outcome(n);if(!nonneg(exposure)||exposure>90||!nonneg(value))continue;
  rows.push({box,exposure,value});
 }
 // One predeclared absence: greatest historical minutes among qualifying currently-out teammates.
 const candidates=[];
 for(const a of injured){
  const present=rows.filter(r=>Object.hasOwn(r.box.players,id(a.id))),absent=rows.filter(r=>!Object.hasOwn(r.box.players,id(a.id)));
  if(present.length<5||absent.length<3)continue;
  const mins=avg(present.map(r=>r.box.players[id(a.id)]));if(mins<22)continue;
  candidates.push({pid:id(a.id),present,absent,mins});
 }
 candidates.sort((a,b)=>b.mins-a.mins||a.pid.localeCompare(b.pid));const x=candidates[0];
 if(!x)return skip("insufficient_matched_with_without_history");
 const outcome=r=>r.value===c.line?null:Number(c.dir==="over"?r.value>c.line:r.value<c.line);
 const samples=a=>a.map(outcome).filter(v=>v!==null),without=samples(x.absent),withPlayer=samples(x.present),all=[...without,...withPlayer];
 if(without.length<3||withPlayer.length<5)return skip("insufficient_decided_history");
 const smoothed=a=>(1+a.reduce((s,v)=>s+v,0))/(a.length+2);
 const neutral=smoothed(all),conditional=smoothed(without),adjustment=clamp((conditional-neutral)*without.length/(without.length+8),-.15,.15);
 const fair=(c.dir==="over"?o:u)/(o+u);
 return{version:1,capturedAt:at,sourceAt:d.generatedAt,injuryAt:new Date(inj.t).toISOString(),metric:def.metric,reason:"eligible",teammateId:x.pid,teammateMinutes:round(x.mins),otherReportedOut:Math.max(0,injured.length-1),nWith:x.present.length,nWithout:x.absent.length,exposureWith:round(avg(x.present.map(r=>r.exposure))),exposureWithout:round(avg(x.absent.map(r=>r.exposure))),line:c.line,side:c.dir,neutralProbability:round(.5*fair+.5*neutral),probability:round(.5*fair+.5*clamp(neutral+adjustment,0,1))};
}
export function evaluate(entries){
 const coverage={},rows=[];
 for(const {pick:p,result:r,day} of entries){
  if(p?.model!=="sim10k-v2"||p.lg!=="nba"||!defs[p.k])continue;
  const w=p.evolutionRedistribution,key=w?.reason||"not_captured";coverage[key]=(coverage[key]||0)+1;
  if(key!=="eligible"||!verifiedResult(r))continue;
  const m=marketRow(p,r,day),f=p.first;if(!m||m.y===null||w.capturedAt!==f.at||w.line!==f.line||w.side!==p.dir||!(Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=12*36e5&&Date.parse(w.injuryAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.injuryAt)<=12*36e5)||![w.probability,w.neutralProbability].every(v=>finite(v)&&v>=0&&v<=1))continue;
  const loss=q=>(q-m.y)**2;rows.push({day,event:m.event,market:m.market,base:loss(m.baseline),neutral:loss(w.neutralProbability),challenger:loss(w.probability),marketLoss:loss(m.marketProb)});
 }
 function summary(a){const e=new Map();for(const r of a){const v=e.get(r.event)||[];v.push(r);e.set(r.event,v)}const eventMean=k=>round(avg([...e.values()].map(rs=>avg(rs.map(r=>r[k])))));return{n:a.length,events:e.size,days:new Set(a.map(r=>r.day)).size,baselineBrier:eventMean("base"),neutralBrier:eventMean("neutral"),challengerBrier:eventMean("challenger"),marketBrier:eventMean("marketLoss"),status:a.length>=200&&e.size>=30&&new Set(a.map(r=>r.day)).size>=14?"manual_review_required":"collecting_data"}}
 return{version:1,mode:"shadow_only",coverage,all:summary(rows),byMarket:Object.fromEntries([...new Set(rows.map(r=>r.market))].map(k=>[k,summary(rows.filter(r=>r.market===k))])),limitations:["NBA only; no historical absence inferred from missing player logs alone.","Complete final team box minutes establish historical participation, not cause of absence.","Within-player conditional differences are observational and can be confounded by schedule, lineup and other injuries.","No causal usage, exact possession redistribution or confirmed starting lineups; no new provider requests or automatic promotion."]};
}
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});}
 const report={updated:new Date().toISOString(),...evaluate(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-redistribution.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Redistribution: "+(report.coverage.eligible||0)+" prospective contexts, "+report.all.n+" settled comparisons");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
