// Separate centralized game-line research, using the actual production simulator's first snapshots.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
const finite=x=>typeof x==="number"&&Number.isFinite(x),rate=x=>finite(x)&&x>=0&&x<=1,id=x=>String(x??""),avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6;
const imp=x=>finite(x)&&Math.abs(x)>=100?(x<0?-x/(-x+100):100/(x+100)):null;
const fullGame={nba:/^(Handicap|Over Under|Total) \(incl\. overtime\)$/,nfl:/^(Handicap|Over Under|Total) \(incl\. overtime\)$/,nhl:/^(Handicap|Over Under|Total) \(incl\. overtime and penalties\)$/,mlb:/^(Handicap|Over Under|Total) \(incl\. extra innings\)$/};
export function dayOf(iso){const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(iso));const v=k=>p.find(x=>x.type===k).value;return v("year")+"-"+v("month")+"-"+v("day")}
export function validPick(p,at){
 const t=Date.parse(at),start=Date.parse(p?.time),feed=Date.parse(p?.feedAt),bookStart=Date.parse(p?.bookStart);
 if(p?.version!==1||p.model!=="games-sim10k-v1"||p.runs!==10000||p.bookmaker!=="hardrockbet"||!fullGame[p.lg]?.test(p.market)||(p.marketPeriod!=null&&p.marketPeriod!=="result")||!["spread","total"].includes(p.kind)||!(feed<=t&&t<start&&t-feed<=9*36e5)||!(Math.abs(bookStart-start)<=15*6e4)||!/^\d+$/.test(id(p.eid))||!id(p.fixtureId)||!/^\d+$/.test(id(p.homeId))||!/^\d+$/.test(id(p.awayId))||id(p.homeId)===id(p.awayId)||!p.homeName||!p.awayName||!p.home||!p.away)return false;
 if(!finite(p.line)||!finite(p.marketLine)||!rate(p.prob)||!rate(p.simProb)||!rate(p.fair)||!finite(p.margin)||!finite(p.total))return false;
 if(p.kind==="spread"&&(!p.market.startsWith("Handicap")||!["home","away"].includes(p.side)||p.line!==(p.side==="home"?p.marketLine:-p.marketLine)))return false;
 if(p.kind==="total"&&(p.market.startsWith("Handicap")||!["over","under"].includes(p.side)||p.line!==p.marketLine||p.line<=0))return false;
 const a=imp(p.price),b=imp(p.otherOdds);if(a===null||b===null||Math.abs(p.fair-a/(a+b))>1e-6||Math.abs(p.prob-(p.fair+p.simProb)/2)>1e-6)return false;
 for(const games of [p.homeGames,p.awayGames]){
  if(!Array.isArray(games)||games.length<3||games.length>20||new Set(games.map(g=>id(g.eid))).size!==games.length||games.some(g=>g.verifiedFinal!==true||!id(g.eid)||id(g.eid)===id(p.eid)||!(Date.parse(g.d)<=t-3*36e5)||!Number.isInteger(g.for)||g.for<0||!Number.isInteger(g.against)||g.against<0))return false;
 }
 return true;
}
const keyOf=p=>[p.lg,p.eid,p.kind].join("|");
export function mergeGamePicks(days,picks,at){
 let added=0,updated=0,rejected=0;const seen=new Set();
 for(const p of picks){
  if(!validPick(p,at)){rejected++;continue}
  const day=dayOf(p.time),key=keyOf(p);if(seen.has(key)){rejected++;continue}seen.add(key);
  const file=days[day]||={version:1,date:day,picks:{}},q={...p,at},prior=file.picks[key];
  if(!prior){file.picks[key]={first:q,last:q,seen:1};added++;}
  else if(prior.first.fixtureId===p.fixtureId&&prior.first.homeId===p.homeId&&prior.first.awayId===p.awayId&&prior.first.time===p.time&&Date.parse(prior.last.at)<Date.parse(at)){prior.last=q;prior.seen++;updated++;}
  else rejected++;
  file.updated=at;
 }
 return{added,updated,rejected};
}
export function saveGamePicks(root,picks,at){
 const out=path.join(root,"game-picks-log"),days={};
 for(const p of picks){if(!validPick(p,at))continue;const day=dayOf(p.time),file=path.join(out,day+".json");if(!days[day]&&fs.existsSync(file))days[day]=JSON.parse(fs.readFileSync(file,"utf8"));}
 const stats=mergeGamePicks(days,picks,at);fs.mkdirSync(out,{recursive:true});
 for(const [day,data] of Object.entries(days))fs.writeFileSync(path.join(out,day+".json"),JSON.stringify(data));
 return stats;
}
export function finalScore(j,p){
 const h=j?.header,c=h?.competitions;if(id(h?.id)!==id(p.eid)||!Array.isArray(c)||c.length!==1||id(c[0].id)!==id(p.eid))return null;
 const status=c[0].status?.type;if(status?.completed!==true||status.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(status.name||""))return null;
 const sides=c[0].competitors||[];if(sides.length!==2)return null;
 const home=sides.find(x=>x.homeAway==="home"&&id(x.team?.id)===id(p.homeId)),away=sides.find(x=>x.homeAway==="away"&&id(x.team?.id)===id(p.awayId));if(!home||!away)return null;
 const score=x=>{const v=x.score?.value??x.score?.displayValue??x.score;return typeof v==="number"||typeof v==="string"&&/^\d+$/.test(v.trim())?Number(v):NaN};
 const hs=score(home),as=score(away);if(!Number.isInteger(hs)||!Number.isInteger(as)||hs<0||as<0)return null;
 return{home:hs,away:as,status:status.name};
}
export function settle(p,s){
 const v=p.kind==="spread"?(p.side==="home"?s.home-s.away:s.away-s.home)+p.line:p.side==="over"?s.home+s.away-p.line:p.line-s.home-s.away;
 return v===0?"P":v>0?"W":"L";
}
export async function gradeGames(log,results,fetchEvent,now=Date.now()){
 let changed=0,pending=0,corrections=0;const at=new Date(now).toISOString();
 for(const [key,item] of Object.entries(log.picks||{})){
  const p=item.first,prior=results.results[key];
  if(!validPick(p,p?.at)){pending++;continue}
  const age=(now-Date.parse(p.time))/36e5;
  if(age<3.5){if(!prior)pending++;continue}
  if(prior&&age>48)continue;
  if(!prior&&age>7*24){pending++;continue;}
  let raw;try{raw=await fetchEvent(p.lg,p.eid)}catch{}
  const s=finalScore(raw,p);if(!s){
   const h=raw?.header,c=h?.competitions;
   const st=id(h?.id)===id(p.eid)&&Array.isArray(c)&&c.length===1&&id(c[0].id)===id(p.eid)?c[0].status?.type:null;
   if(prior&&st&&(st.completed!==true||st.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(st.name||""))){((results.corrections||={})[key]||=[]).push({at,prior,reason:"final_status_retracted"});delete results.results[key];changed++;corrections++;pending++;}
   else if(!prior)pending++;continue;
  }
  const r=settle(p,s);
  if(prior?.home===s.home&&prior?.away===s.away&&prior.r===r)continue;
  if(prior){((results.corrections||={})[key]||=[]).push({at,prior});corrections++;}
  results.results[key]={r,home:s.home,away:s.away,at,verification:{version:1,source:"ESPN final event summary",status:s.status,final:true}};
  changed++;
 }
 return{changed,pending,corrections};
}
function verified(p,r){return validPick(p,p?.at)&&r?.verification?.source==="ESPN final event summary"&&r.verification.version===1&&r.verification.final===true&&/^STATUS_FINAL(?:_|$)/.test(r.verification.status||"")&&Date.parse(r.at)>Date.parse(p.time)&&Number.isInteger(r.home)&&r.home>=0&&Number.isInteger(r.away)&&r.away>=0&&settle(p,r)===r.r}
const weights=[0,.25,.5,.75,1],forecast=(p,w)=>p.fair*(1-w)+p.simProb*w;
function loss(r,w){return (forecast(r.p,w)-r.y)**2}
function eventMean(rows,fn){const e=new Map();for(const r of rows){const k=r.p.lg+":"+r.p.eid,a=e.get(k)||[];a.push(fn(r));e.set(k,a)}return avg([...e.values()].map(avg))}
function summarize(rows){
 const decided=rows.filter(r=>r.y!==null),events=new Set(decided.map(r=>r.p.lg+":"+r.p.eid)),days=[...new Set(decided.map(r=>r.day))].sort();
 const holdout=[];
 for(let i=14;i<days.length;i++){
  const test=decided.filter(r=>r.day===days[i]),cut=Math.min(...test.map(r=>Date.parse(r.p.at))),train=decided.filter(r=>r.day<days[i]&&Date.parse(r.result.at)<cut);
  if(train.length<100||new Set(train.map(r=>r.p.lg+":"+r.p.eid)).size<50||new Set(train.map(r=>r.day)).size<14)continue;
  const w=[...weights].sort((a,b)=>eventMean(train,r=>loss(r,a))-eventMean(train,r=>loss(r,b))||Math.abs(a-.5)-Math.abs(b-.5))[0];
  for(const r of test)holdout.push({...r,w});
 }
 const hd=new Set(holdout.map(r=>r.day)).size,he=new Set(holdout.map(r=>r.p.lg+":"+r.p.eid)).size;
 return{n:decided.length,wins:decided.filter(r=>r.y===1).length,losses:decided.filter(r=>r.y===0).length,pushes:rows.length-decided.length,events:events.size,days:days.length,meanProbability:round(avg(decided.map(r=>r.p.prob))),actual:round(avg(decided.map(r=>r.y))),eventWeightedBrier:round(eventMean(decided,r=>loss(r,.5))),marketBrier:round(eventMean(decided,r=>loss(r,0))),weights:Object.fromEntries(weights.map(w=>[w,round(eventMean(decided,r=>loss(r,w)))])),holdout:{n:holdout.length,days:hd,events:he,eventWeightedImprovement:round(eventMean(holdout,r=>loss(r,.5)-loss(r,r.w))),status:holdout.length>=100&&he>=50&&hd>=14?"manual_review_required":"collecting_data"}};
}
export function evaluate(entries){
 const rows=[],coverage={logged:entries.length,pending:0,invalid:0,verified:0};
 for(const {pick,result,day} of entries){const p=pick.first;if(!validPick(p,p?.at)){coverage.invalid++;continue}if(!result){coverage.pending++;continue}if(!verified(p,result)){coverage.invalid++;continue}coverage.verified++;rows.push({p,result,day,y:result.r==="P"?null:Number(result.r==="W")});}
 const byMarket=Object.fromEntries([...new Set(rows.map(r=>r.p.lg+":"+r.p.kind))].sort().map(k=>[k,summarize(rows.filter(r=>r.p.lg+":"+r.p.kind===k))]));
 return{version:1,mode:"shadow_only",coverage,all:summarize(rows),byMarket,limitations:["First forecast per game and market, kept separate from player props; later observations never change the first line or side.","Only explicit supported full-game settlement labels, matched teams and verified final scores. Ambiguous labels, moneyline, regulation-only markets and cancellations are excluded or pending. Score-based research is not official sportsbook settlement; shortened games, special rules and later corrections need review.","Game simulator weights are not changed. Walk-forward market blend research uses only grades available before the test decision. All-sport metrics are descriptive; review per league and market.","No automatic promotion or additional paid provider requests."]}
}
export async function runGameIntelligence(root,fetchEvent,now=Date.now()){
 const log=path.join(root,"game-picks-log"),out=path.join(root,"game-picks-results"),entries=[],health={changed:0,pending:0,corrections:0};
 fs.mkdirSync(out,{recursive:true});
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
  const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")),rf=path.join(out,file),results=fs.existsSync(rf)?JSON.parse(fs.readFileSync(rf,"utf8")):{version:1,results:{}};
  const g=await gradeGames(picks,results,fetchEvent,now);for(const k of Object.keys(health))health[k]+=g[k];
  if(g.changed){results.updated=new Date(now).toISOString();fs.writeFileSync(rf,JSON.stringify(results));}
  for(const [key,pick] of Object.entries(picks.picks||{}))entries.push({pick,result:results.results[key],day:file.slice(0,10)});
 }
 let snapshotHealth=null;try{snapshotHealth=JSON.parse(fs.readFileSync(path.join(log,"health.json"),"utf8"))}catch{}
 const report={updated:new Date().toISOString(),...evaluate(entries),grading:health,snapshotHealth};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-games.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Game intelligence: "+report.coverage.logged+" logged, "+report.coverage.verified+" verified; "+report.coverage.pending+" pending");return report;
}
