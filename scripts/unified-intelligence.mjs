// Fixed prospective challenger; not live grading. The market prior is applied only once.
import {row as marketRow} from "./evolution-market.mjs";
import {auditUnified} from "./watchdog-unified.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x),rate=x=>finite(x)&&x>=0&&x<=1,mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6,id=x=>String(x??"");
const imp=x=>Number.isInteger(x)&&Math.abs(x)>=100?(x<0?-x/(100-x):100/(100+x)):null;
const NBA={points:"points",threes:"threePointFieldGoalsMade-threePointFieldGoalsAttempted",totalRebounds:"totalRebounds",assists:"assists"};
const NFL={passingAttempts:"passingAttempts",passingYards:"passingYards",completions:"completions",passingTouchdowns:"passingTouchdowns",interceptions:"interceptions",rushingAttempts:"rushingAttempts",rushingYards:"rushingYards",rushingTouchdowns:"rushingTouchdowns",receivingYards:"receivingYards",receptions:"receptions",receivingTouchdowns:"receivingTouchdowns"};
const outcome=(v,line,side)=>v===line?null:Number(side==="over"?v>line:v<line);
const shrink=(rows,weights)=>{let w=0,l=0;rows.forEach((y,i)=>{if(y===1)w+=weights[i];else if(y===0)l+=weights[i]});return rows.filter(y=>y!==null).length>=5?(w+1)/(w+l+2):null;};
const fresh=(w,at,src)=>w?.version===1&&w.capturedAt===at&&w.sourceAt===src;
function matchedShares(c,p,games,h,src,at){
 if(h?.version!==1||h.generatedAt!==src||!Array.isArray(h.boxes))return {status:"unavailable",n:0};
 const metric=c.lg==="nba"?"usg":/^rush/.test(c.k)?"carry":/^(receiving|receptions)/.test(c.k)?"target":null;
 if(!metric)return {status:"not_applicable",n:0};
 const samples=[];
 for(const g of games){
  const boxes=h.boxes.filter(b=>id(b.teamId)===id(p.t.id)&&id(b.eventId)===id(g.eid)&&Date.parse(b.gameTime)===Date.parse(g.d)&&finite(b.t)&&b.t<=Math.min(Date.parse(at),Date.parse(src)+15*60000));
  if(boxes.length!==1)continue;
  const b=boxes[0],x=metric==="usg"?b.usage?.players?.[id(p.id)]?.estimatedUSGPct:b.metrics?.[metric]?.players?.[id(p.id)]?.share;
  if(finite(x)&&x>=0&&x<=(metric==="usg"?100:1))samples.push(x);
 }
 return {status:samples.length>=3?"matched_descriptive":"insufficient",metric,n:samples.length,mean:samples.length>=3?round(mean(samples)):null,usedInProbability:false};
}
export function captureUnified(c,d,history,at){
 const model="unified-v1",base={version:1,model,mode:"shadow_only",capturedAt:at,league:c?.lg,event:id(c?.eid),player:id(c?.pid),team:c?.team,marketKey:c?.k},fail=(reason,extra={})=>({...base,reason,...extra});
 const stat=(c?.lg==="nba"?NBA:c?.lg==="nfl"?NFL:{})[c?.k],t=Date.parse(at),src=Date.parse(d?.generatedAt),start=Date.parse(c?.time);
 if(!stat||c.model!=="sim10k-v2")return fail("unsupported_market");
 if(d?.league!==c.lg||!(src<=t&&t<start&&t-src<=6*36e5))return fail("stale_or_missing_source");
 if(!["over","under"].includes(c.dir)||!finite(c.line)||c.features?.hasBook!==true||c.features?.bookLineMatches!==true)return fail("unmatched_market");
 const o=imp(c.features.overOdds),u=imp(c.features.underOdds);if(o===null||u===null||c.price!==(c.dir==="over"?c.features.overOdds:c.features.underOdds))return fail("unmatched_market");
 const market=(c.dir==="over"?o:u)/(o+u);
 const players=(d.TP||[]).filter(p=>id(p.id)===id(c.pid)&&id(p.t?.eid)===id(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live===false);
 if(players.length!==1)return fail("unverified_fixture");
 const p=players[0],recent=(p.g||[]).filter(g=>Date.parse(g.d)<=src-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,12);
 // NFL logs may omit event IDs. Resolve only against a unique final team-schedule
 // entry with matching kickoff, opponent and home/away; never guess from date alone.
 const teamHistory=d.gameHistory?.[id(p.t.id)];
 const games=recent.map(g=>{
  if(c.lg!=="nfl"||id(g.eid))return g;
  if(teamHistory?.generatedAt!==d.generatedAt||!Array.isArray(teamHistory.games)||!g.o||!["h","a"].includes(g.h))return g;
  const matches=teamHistory.games.filter(x=>id(x.eid)&&x.verifiedFinal===true&&Date.parse(x.d)===Date.parse(g.d)&&x.o===g.o&&x.ha===(g.h==="h"?"home":"away"));
  return matches.length===1?{...g,eid:id(matches[0].eid)}:g;
 });
 if(games.length<8||games.some(g=>!id(g.eid))||new Set(games.map(g=>id(g.eid))).size!==games.length||new Set(games.map(g=>Date.parse(g.d))).size!==games.length||games.some(g=>!Number.isInteger(g.n?.[stat])))return fail("invalid_history");
 const ys=games.map(g=>outcome(g.n[stat],c.line,c.dir)),weights=games.map((_,i)=>.88**i),trend=shrink(ys,weights);
 const share=matchedShares(c,p,games,history,d.generatedAt,at);
 if(trend===null)return fail("insufficient_decided_history",{share});
 const role=c.lg==="nba"?c.evolutionRole:c.gridironShadow,raw=c.lg==="nba"?role?.rawProbability:role?.raw;
 if(!fresh(role,at,d.generatedAt)||role.line!==c.line||role.side!==c.dir||!rate(raw))return fail("missing_opportunity_efficiency",{share});
 let context=null,contextMethod=null;
 if(c.lg==="nba"){
  const w=c.evolutionEnvironment;
  if(fresh(w,at,d.generatedAt)&&w.reason==="eligible"&&w.line===c.line&&w.side===c.dir&&id(w.event)===id(c.eid)&&rate(w.probability)){context=2*w.probability-market;contextMethod="shared_pace_efficiency_scenarios";}
 }else{
  // Final score margin is a historical script proxy, not play-by-play game state.
  const teams=(d.teams||[]).filter(x=>id(x.eid)===id(c.eid)),a=teams.find(x=>id(x.id)===id(p.t.id)),b=teams.find(x=>x!==a);
  const h=d.gameHistory?.[id(p.t.id)],hist=h?.games;
  if(teams.length===2&&a&&b&&a.ab===c.team&&a.opp===b.ab&&b.opp===a.ab&&a.live===false&&b.live===false&&Date.parse(a.time)===start&&Date.parse(b.time)===start&&finite(a.sp)&&finite(b.sp)&&Math.abs(a.sp+b.sp)<.01&&Math.abs(a.sp)<=30&&h?.generatedAt===d.generatedAt&&Array.isArray(hist)){
   const margins=games.map(g=>hist.filter(x=>id(x.eid)===id(g.eid)&&Date.parse(x.d)===Date.parse(g.d)&&x.verifiedFinal===true&&Number.isInteger(x.for)&&Number.isInteger(x.against)&&x.for>=0&&x.against>=0));
   if(margins.every(x=>x.length===1)){const ww=margins.map(([x],i)=>weights[i]*(.5+.5*Math.exp(-Math.abs((x.for-x.against)+a.sp)/14)));context=shrink(ys,ww);contextMethod="historical_final_margin_similarity";}
  }
 }
 if(!rate(context))return fail("missing_game_environment",{share});
 const signals={trend:round(trend),opportunityEfficiency:round(raw),environment:round(context)};
 if(Math.min(...Object.values(signals))<.35&&Math.max(...Object.values(signals))>.65)return fail("conflicting_signals",{share,signals,contextMethod});
 const probability=round(.5*market+.5*(.25*trend+.5*raw+.25*context));
 return {...base,reason:"eligible",sourceAt:d.generatedAt,line:c.line,side:c.dir,price:c.price,market:round(market),signals,contextMethod,share,n:games.length,probability,availability:c.unifyAvailability?.lineupStatus??"unverified",weights:{market:.5,trend:.125,opportunityEfficiency:.25,environment:.125}};
}
export function evaluateUnified(entries){
 const coverage={},groups=new Map();
 for(const {pick:p,result:r,day} of entries){
  if(!["nba","nfl"].includes(p?.lg)||p.model!=="sim10k-v2")continue;
  const w=p.unifiedShadow,k=w?.reason??"not_captured";coverage[k]=(coverage[k]||0)+1;
  const f=p.first,v=r?.verification;
  if(k!=="eligible"||w.version!==1||w.model!=="unified-v1"||w.capturedAt!==f?.at||w.line!==f.line||w.side!==p.dir||w.price!==f.price||!rate(w.probability)||!(Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=6*36e5)||v?.version!==1||v.final!==true||v.participation!=="boxscore_active"||v.source!=="ESPN event summary + player gamelog"||!(Date.parse(v.verifiedAt)>=Date.parse(r.at)))continue;
  if(auditUnified(p).status!=="ok")continue;
  const m=marketRow(p,r,day);if(!m||m.y===null||!/^\d{4}-\d{2}-\d{2}$/.test(day))continue;
  const key=[p.lg,p.eid,p.pid,p.k].join("|"),a=groups.get(key)||[];a.push({...m,challenger:w.probability});groups.set(key,a);
 }
 const rows=[...groups.values()].filter(a=>a.length===1).flat(),duplicateExcluded=[...groups.values()].filter(a=>a.length>1).flat().length;
 const summary=rs=>{const events=new Map();for(const r of rs){const k=r.league+":"+r.event,a=events.get(k)||[];a.push((r.baseline-r.y)**2-(r.challenger-r.y)**2);events.set(k,a)}const days=new Set(rs.map(r=>r.day)).size,weeks=new Set(rs.map(r=>Math.floor((Date.parse(r.day)-Date.UTC(1970,0,5))/6048e5))).size;
 const brier=k=>round(mean(rs.map(r=>(r[k]-r.y)**2))),log=k=>round(mean(rs.map(r=>{const q=Math.min(.999999,Math.max(.000001,r[k]));return -(r.y*Math.log(q)+(1-r.y)*Math.log(1-q))})));
 return {n:rs.length,events:events.size,days,weeks,baselineBrier:brier("baseline"),challengerBrier:brier("challenger"),marketBrier:brier("marketProb"),baselineLogLoss:log("baseline"),challengerLogLoss:log("challenger"),eventWeightedImprovement:round(mean([...events.values()].map(mean))),status:rs.length>=200&&events.size>=30&&(rs[0]?.league==="nfl"?weeks>=6:days>=14)?"manual_review_required":"collecting_data"};};
 return {version:1,mode:"shadow_only",coverage,duplicateExcluded,byLeague:Object.fromEntries(["nba","nfl"].map(lg=>[lg,summary(rows.filter(r=>r.league===lg))])),byMarket:Object.fromEntries([...new Set(rows.map(r=>r.league+":"+r.market))].map(k=>[k,summary(rows.filter(r=>r.league+":"+r.market===k))])),promotion:"manual_only",limitations:["Fixed uncalibrated exploratory weights; correlated historical signals are not independent.","Team shares are matched descriptive evidence only, not forecast adjustments.","NFL final-margin similarity is a script proxy, not observed game state.","No live grade changes, no availability inference, no automatic promotion."]};
}
