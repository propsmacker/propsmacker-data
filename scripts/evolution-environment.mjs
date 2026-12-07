// NBA shared game-environment scenario research. No new provider calls.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {row as marketRow} from "./evolution-market.mjs";
import {verifiedResult} from "./grade-picks.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x),avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),id=x=>String(x??"");
const defs={points:["points"],threes:["threePointFieldGoalsMade-threePointFieldGoalsAttempted"],totalRebounds:["totalRebounds"],assists:["assists"],pra:["points","totalRebounds","assists"],pr:["points","totalRebounds"],pa:["points","assists"],ra:["totalRebounds","assists"]};
const imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
export function pace(s){
 const fields=["avgFieldGoalsAttempted","avgFreeThrowsAttempted","avgOffensiveRebounds","avgTurnovers"];
 if(!s||!fields.every(k=>finite(s[k])&&s[k]>=0)||!(s.gamesPlayed>=5))return null;
 const p=s.avgFieldGoalsAttempted+.44*s.avgFreeThrowsAttempted-s.avgOffensiveRebounds+s.avgTurnovers;
 return p>=75&&p<=125?p:null;
}
export function environment(d,eid,at){
 const t=Date.parse(at),src=Date.parse(d?.generatedAt),defAt=d?.DEF?.t;
 if(d?.league!=="nba"||!(src<=t&&t-src<=12*36e5)||!finite(defAt)||defAt>t||t-defAt>12*36e5)return null;
 const teams=(d.teams||[]).filter(x=>id(x.eid)===id(eid));
 if(teams.length!==2)return null;
 const [a,b]=teams;
 if(!a.ab||!b.ab||a.ab===b.ab||a.opp!==b.ab||b.opp!==a.ab||a.live===true||b.live===true||Date.parse(a.time)!==Date.parse(b.time)||!(t<Date.parse(a.time)))return null;
 const valid=Object.values(d.DEF.teams||{}).map(x=>({p:pace(x.own),pts:x.own?.avgPoints})).filter(x=>x.p!==null&&finite(x.pts)&&x.pts>=75&&x.pts<=150);
 if(valid.length<20)return null;
 const pa=pace(d.DEF.teams?.[a.ab]?.own),pb=pace(d.DEF.teams?.[b.ab]?.own);
 if(pa===null||pb===null||!finite(a.ou)||a.ou!==b.ou||a.ou<160||a.ou>300||!finite(a.sp)||!finite(b.sp)||Math.abs(a.sp+b.sp)>.01||Math.abs(a.sp)>35)return null;
 const leaguePace=avg(valid.map(x=>x.p)),leagueTotal=2*avg(valid.map(x=>x.pts)),expectedPace=(pa+pb)/2;
 const paceRatio=clamp(expectedPace/leaguePace,.9,1.1),efficiencyRatio=clamp(a.ou/(leagueTotal*paceRatio),.9,1.1),spread=Math.abs(a.sp);
 // Fixed exploratory scenarios; weights are not empirically calibrated event probabilities.
 const blowout=spread>=12?.25:spread>=7?.16:.08,ot=spread<=4?.06:.03,regular=1-blowout-ot;
 const scenarios=[{name:"slow",weight:regular/4,pace:.94,minutes:1},{name:"normal",weight:regular/2,pace:1,minutes:1},{name:"fast",weight:regular/4,pace:1.06,minutes:1},{name:"blowout",weight:blowout,pace:1,minutes:.88},{name:"overtime",weight:ot,pace:1,minutes:53/48}];
 return{version:1,sourceAt:d.generatedAt,defenseAt:new Date(defAt).toISOString(),capturedAt:at,event:id(eid),start:a.time,teams:[a.ab,b.ab].sort(),expectedPace:round(expectedPace),leaguePace:round(leaguePace),paceRatio,efficiencyRatio,total:a.ou,spread,scenarios};
}
export function capture(c,d,at){
 if(c?.lg!=="nba"||c.model!=="sim10k-v2")return null;
 if(!defs[c.k]){
  const env=environment(d,c.eid,at);
  if(!env||Date.parse(env.start)!==Date.parse(c.time))return {version:1,capturedAt:at,reason:"unsupported_market_missing_context"};
  const players=(d.TP||[]).filter(p=>id(p.id)===id(c.pid)&&id(p.t?.eid)===id(c.eid)&&p.t?.ab===c.team&&env.teams.includes(c.team)&&Date.parse(p.t?.time)===Date.parse(c.time)&&p.t?.live!==true);
  if(players.length!==1)return {version:1,capturedAt:at,reason:"unsupported_market_unmatched_player"};
  // Preserve factual game context, but do not scale rare defensive events with unvalidated multipliers.
  const {scenarios,...context}=env;
  return {...context,reason:"context_only_unsupported_market",market:c.k,line:c.line,side:c.dir};
 }
 const skip=reason=>({version:1,capturedAt:at,reason});
 const env=environment(d,c.eid,at);
 if(!env||Date.parse(env.start)!==Date.parse(c.time))return skip("missing_or_stale_game_context");
 if(!["over","under"].includes(c.dir)||!finite(c.line)||c.line<0||c.features?.hasBook!==true||c.features?.bookLineMatches!==true)return skip("unmatched_market");
 const o=imp(c.features.overOdds),u=imp(c.features.underOdds);if(o===null||u===null)return skip("unmatched_market");
 const players=(d.TP||[]).filter(p=>id(p.id)===id(c.pid)&&id(p.t?.eid)===id(c.eid)&&p.t?.ab===c.team&&env.teams.includes(c.team)&&Date.parse(p.t?.time)===Date.parse(c.time)&&p.t?.live!==true);
 if(players.length!==1)return skip("unmatched_player");
 const games=(players[0].g||[]).filter(g=>Date.parse(g.d)<=Date.parse(env.sourceAt)-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,12);
 if(games.length<8||new Set(games.map(g=>Date.parse(g.d))).size!==games.length)return skip("insufficient_history");
 const rows=games.map(g=>({m:g.n?.minutes,parts:defs[c.k].map(k=>g.n?.[k])}));
 if(rows.some(r=>!finite(r.m)||r.m<=0||r.m>65||r.parts.some(v=>!Number.isInteger(v)||v<0)))return skip("invalid_history");
 const fair=(c.dir==="over"?o:u)/(o+u),regular=avg(rows.map(r=>r.m))>=28;
 // Rescale historical empirical samples, with the same scenario per game.
 // Neutral challenger shares the same history and market blend, isolating context changes.
 const predict=(s,context)=>{
  let wins=0,losses=0;
  for(const r of rows){
   const value=Math.round(r.parts.reduce((n,v,i)=>{
    const efficiency=defs[c.k][i]==="totalRebounds"?1:context?env.efficiencyRatio:1;
    return n+v*(context?env.paceRatio*s.pace*efficiency*(regular?s.minutes:1):1);
   },0));
   if(value===c.line)continue;
   if(c.dir==="over"?value>c.line:value<c.line)wins++;else losses++;
  }
  return wins+losses>=5?.5*fair+.5*(wins+1)/(wins+losses+2):null;
 };
 const neutral=predict({},false),scenarios=env.scenarios.map(s=>({name:s.name,weight:s.weight,probability:predict(s,true)}));
 if(neutral===null||scenarios.some(s=>s.probability===null))return skip("insufficient_decided_history");
 return{...env,reason:"eligible",market:c.k,line:c.line,side:c.dir,regularMinutesProxy:regular,historyN:rows.length,neutralProbability:neutral,probability:scenarios.reduce((n,s)=>n+s.weight*s.probability,0),scenarios};
}
function valid(w,p){
 const f=p.first,t=Date.parse(f?.at),sum=w?.scenarios?.reduce((n,s)=>n+s.weight,0);
 return w?.version===1&&w.reason==="eligible"&&w.capturedAt===f?.at&&w.event===id(p.eid)&&Date.parse(w.start)===Date.parse(p.time)&&w.line===f.line&&w.side===p.dir&&w.market===p.k&&Date.parse(w.sourceAt)<=t&&t-Date.parse(w.sourceAt)<=12*36e5&&Date.parse(w.defenseAt)<=t&&t-Date.parse(w.defenseAt)<=12*36e5&&t<Date.parse(p.time)&&w.scenarios.length===5&&Math.abs(sum-1)<1e-8&&[w.neutralProbability,w.probability,...w.scenarios.map(s=>s.probability)].every(v=>finite(v)&&v>=0&&v<=1)&&w.scenarios.every(s=>finite(s.weight)&&s.weight>=0)&&Math.abs(w.probability-w.scenarios.reduce((n,s)=>n+s.weight*s.probability,0))<1e-8;
}
export function joint(a,b){
 if(a.event!==b.event||a.capturedAt!==b.capturedAt||a.sourceAt!==b.sourceAt||a.scenarios.length!==b.scenarios.length||a.scenarios.some((s,i)=>s.name!==b.scenarios[i].name||Math.abs(s.weight-b.scenarios[i].weight)>1e-10))return null;
 return{shared:a.scenarios.reduce((n,s,i)=>n+s.weight*s.probability*b.scenarios[i].probability,0),independent:a.probability*b.probability};
}
export function evaluate(entries){
 const coverage={},rows=[],groups=new Map();
 for(const {pick:p,result:r,day} of entries){
  if(p?.model!=="sim10k-v2"||p.lg!=="nba"||!defs[p.k])continue;
  const w=p.evolutionEnvironment,k=w?.reason||"not_captured";coverage[k]=(coverage[k]||0)+1;
  if(!verifiedResult(r)||!valid(w,p))continue;
  const m=marketRow(p,r,day);if(!m||m.y===null)continue;
  const loss=q=>(q-m.y)**2;rows.push({event:m.event,day,market:m.market,base:loss(m.baseline),neutral:loss(w.neutralProbability),shadow:loss(w.probability),marketLoss:loss(m.marketProb)});
  // Half-point points markets only; one first observation per distinct player,
  // same capture timestamp and game; bounded deterministic selection (not user parlays).
  if(p.k==="points"&&Math.abs(p.line%1-.5)<1e-8){
   const key=m.event+"|"+w.capturedAt,group=groups.get(key)||[];group.push({pid:id(p.pid),dir:p.dir,w,y:m.y,day,event:m.event});groups.set(key,group);
  }
 }
 const pairs=[],eventsUsed=new Set();
 for(const [key,g] of [...groups].sort((a,b)=>a[0].localeCompare(b[0]))){
  if(eventsUsed.has(g[0].event))continue;
  const byId=new Map();for(const r of g){const a=byId.get(r.pid)||[];a.push(r);byId.set(r.pid,a)}
  const a=[...byId].filter(([,v])=>v.length===1).sort((x,y)=>x[0].localeCompare(y[0])).slice(0,8).map(([,v])=>v[0]);
  if(a.length<2)continue;eventsUsed.add(g[0].event);
  for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){
   const q=joint(a[i].w,a[j].w);if(!q)continue;const y=a[i].y*a[j].y;
   pairs.push({event:a[i].event,day:a[i].day,base:(q.independent-y)**2,shadow:(q.shared-y)**2});
  }
 }
 function summary(a,keys){const e=new Map();for(const r of a){const v=e.get(r.event)||[];v.push(r);e.set(r.event,v)}const days=new Set(a.map(r=>r.day)).size;return{n:a.length,events:e.size,days,...Object.fromEntries(keys.map(([name,k])=>[name,round(avg([...e.values()].map(rs=>avg(rs.map(r=>r[k])))))])),status:a.length>=200&&e.size>=30&&days>=14?"manual_review_required":"collecting_data"}}
 const keys=[["baselineBrier","base"],["neutralBrier","neutral"],["challengerBrier","shadow"],["marketBrier","marketLoss"]];
 return{version:1,mode:"shadow_only",coverage,all:summary(rows,keys),byMarket:Object.fromEntries([...new Set(rows.map(r=>r.market))].sort().map(k=>[k,summary(rows.filter(r=>r.market===k),keys)])),sharedScenarioPairs:summary(pairs,[["independentBrier","base"],["sharedScenarioBrier","shadow"]]),limitations:["NBA only; approximate possessions per game include overtime and are not official regulation pace.","ESPN displayed game total/spread are context, not necessarily Hard Rock quotes; individual prices must match Hard Rock.","Scenario weights and multipliers are fixed research assumptions, not calibrated blowout or overtime probabilities.","Conditional independence within scenarios omits direct player, team and stat dependencies; not a full possession simulator or a joint price engine.","Neutral comparison uses the same historical samples and market blend; existing production already uses context, so no automatic additive adjustment.","First-snapshot, verified outcomes only; event weighting does not remove all dependence. No automatic promotion or paid requests."]};
}
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});}
 const report={updated:new Date().toISOString(),...evaluate(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-environment.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Environment: "+(report.coverage.eligible||0)+" first contexts, "+report.all.n+" settled forecasts, "+report.sharedScenarioPairs.n+" settled paired outcomes");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
