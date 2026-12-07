// Separate sport-specific research lanes. Never changes live picks.
import {row as marketRow} from "./evolution-market.mjs";
const finite=x=>typeof x==="number"&&Number.isFinite(x),rate=x=>finite(x)&&x>=0&&x<=1,mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6;
export const POLICIES=Object.freeze({
 nba:Object.freeze({engine:"COURTVISION",model:"role-v1",minDecisions:200,minEvents:30,minDays:14,minWeeks:0}),
 nfl:Object.freeze({engine:"GRIDIRON",model:"nfl-volume-efficiency-v1",minDecisions:200,minEvents:30,minDays:0,minWeeks:6}),
 nhl:Object.freeze({engine:"ICEVISION",model:"role-v1",minDecisions:200,minEvents:30,minDays:14,minWeeks:0}),
 mlb:Object.freeze({engine:"DIAMOND",model:null,minDecisions:200,minEvents:30,minDays:14,minWeeks:0})
});
const NFL=Object.freeze({
 passingAttempts:["passingAttempts","volume"],passingYards:["passingAttempts","yards"],completions:["passingAttempts","conversion"],passingTouchdowns:["passingAttempts","conversion"],interceptions:["passingAttempts","conversion"],
 rushingAttempts:["rushingAttempts","volume"],rushingYards:["rushingAttempts","yards"],rushingTouchdowns:["rushingAttempts","conversion"],
 receivingYards:["receivingTargets","yards"],receptions:["receivingTargets","conversion"],receivingTouchdowns:["receivingTargets","conversion"]
});
const imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
// Exact weighted empirical distribution: no random draws. Sample opportunity separately
// from observed per-opportunity efficiency, retaining signed yardage.
export function nflDistribution(rows,kind,line,side){
 if(!Array.isArray(rows)||rows.length<8||rows.length>12||!["volume","yards","conversion"].includes(kind)||!finite(line)||!["over","under"].includes(side))return null;
 if(rows.some(r=>!Number.isInteger(r.e)||r.e<0||r.e>100||!Number.isInteger(r.y)||Math.abs(r.y)>1000||(r.e===0&&r.y!==0)||(kind==="conversion"&&(r.y<0||r.y>r.e))||(kind==="volume"&&r.y!==r.e)))return null;
 const weights=rows.map((_,i)=>Math.pow(.88,i)),total=weights.reduce((a,b)=>a+b,0),active=rows.map((r,i)=>({...r,w:weights[i]})).filter(r=>r.e>0);
 if(active.length<6||active.reduce((s,r)=>s+r.e,0)<12)return null;
 let win=0,loss=0,push=0,expected=0,mass=0;
 const add=(v,w)=>{expected+=v*w;mass+=w;if(v===line)push+=w;else if(side==="over"?v>line:v<line)win+=w;else loss+=w;};
 for(let i=0;i<rows.length;i++){
  const e=rows[i].e,w=weights[i]/total;
  if(kind==="volume"){add(e,w);continue;}
  if(kind==="conversion"){
   // Beta-binomial predictive counts: Jeffreys prior and observed opportunities.
   const hits=active.reduce((s,r)=>s+r.y,0),trials=active.reduce((s,r)=>s+r.e,0),a=hits+.5,b=trials-hits+.5;
   let p0=1;for(let j=0;j<e;j++)p0*=(b+j)/(a+b+j);
   let p=p0;
   for(let k=0;k<=e;k++){add(k,w*p);if(k<e)p*=((e-k)/(k+1))*((a+k)/(b+e-k-1));}
  }else{
   const aw=active.reduce((s,r)=>s+r.w,0);
   for(const r of active)add(Math.round(e*r.y/r.e),w*r.w/aw);
  }
 }
 if(!(win+loss>1e-9)||Math.abs(mass-1)>1e-6)return null;
 // Small-sample shrinkage prevents exact zero/one estimates.
 return {raw:round(((win/(win+loss))*rows.length+1)/(rows.length+2)),mean:round(expected/mass),push:round(push/mass),projectedExposure:round(rows.reduce((s,r,i)=>s+r.e*weights[i],0)/total)};
}
export function captureNFL(c,d,at){
 const def=NFL[c?.k],t=Date.parse(at),src=Date.parse(d?.generatedAt),start=Date.parse(c?.time);
 if(c?.lg!=="nfl"||c.model!=="sim10k-v2"||!def||d?.league!=="nfl"||!finite(c.line)||!rate(c.prob)||!(src<=t&&t<start)||t-src>864e5||c.features?.hasBook!==true||c.features?.bookLineMatches!==true)return null;
 const po=imp(c.features.overOdds),pu=imp(c.features.underOdds);
 if(po===null||pu===null||c.price!==(c.dir==="under"?c.features.underOdds:c.features.overOdds))return null;
 const players=(d.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live!==true);
 if(players.length!==1)return null;
 const games=(players[0].g||[]).filter(g=>finite(Date.parse(g.d))&&Date.parse(g.d)<=src-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,12);
 if(new Set(games.map(g=>Date.parse(g.d))).size!==games.length)return null;
 const [metric,kind]=def,forecast=nflDistribution(games.map(g=>({e:g.n?.[metric],y:g.n?.[c.k]})),kind,c.line,c.dir);
 if(!forecast)return null;
 const fair=(c.dir==="under"?pu:po)/(po+pu);
 return {version:1,model:POLICIES.nfl.model,source:"ESPN",sourceAt:d.generatedAt,capturedAt:at,metric,distribution:kind,n:games.length,line:c.line,side:c.dir,price:c.price,probability:round(.5*forecast.raw+.5*fair),...forecast};
}
function summary(rs,policy){
 const settled=rs.filter(r=>r.y!==null),days=new Set(settled.map(r=>r.day)).size,events=new Set(settled.map(r=>r.event)).size,weeks=new Set(settled.map(r=>Math.floor((Date.parse(r.day)-Date.UTC(1970,0,5))/6048e5))).size;
 const loss=(r,k)=>(r[k]-r.y)**2,byEvent=new Map();
 for(const r of settled){const a=byEvent.get(r.event)||[];a.push(loss(r,"baseline")-loss(r,"challenger"));byEvent.set(r.event,a);}
 const n=settled.length,improvement=mean([...byEvent.values()].map(mean));
 const enough=n>=policy.minDecisions&&events>=policy.minEvents&&days>=policy.minDays&&weeks>=policy.minWeeks;
 return {decisions:n,pushes:rs.length-n,events,days,weeks,baselineBrier:round(mean(settled.map(r=>loss(r,"baseline")))),challengerBrier:round(mean(settled.map(r=>loss(r,"challenger")))),eventWeightedImprovement:round(improvement),status:!policy.model?"data_validation_required":!enough?"collecting_data":improvement>0?"manual_review_required":"no_improvement"};
}
export function sportAudit(entries){
 const lanes=Object.fromEntries(Object.keys(POLICIES).map(lg=>[lg,{rows:[],excluded:{}}]));
 for(const {pick:p,result:r,day} of entries){
  const lane=lanes[p?.lg];if(!lane)continue;
  const policy=POLICIES[p.lg],skip=k=>lane.excluded[k]=(lane.excluded[k]||0)+1;
  if(!policy.model){skip("engine_not_enabled");continue;}
  const f=p.first,w=p.lg==="nfl"?p.gridironShadow:p.evolutionRole;
  if(!w){skip("missing_forecast");continue;}
  if(!r){skip("pending");continue;}
  if(r.verification?.version!==1||r.verification.source!=="ESPN event summary + player gamelog"||r.verification.final!==true||r.verification.participation!=="boxscore_active"||!(Date.parse(r.verification.verifiedAt)>=Date.parse(r.at))){skip("unverified_final");continue;}
  const m=marketRow(p,r,day);
  if(!m||!/^\d{4}-\d{2}-\d{2}$/.test(day)||w.version!==1||w.source!=="ESPN"||!rate(w.probability)||w.line!==f.line||w.side!==p.dir||w.capturedAt!==f.at||!(Date.parse(w.sourceAt)<=Date.parse(f.at)&&Date.parse(f.at)-Date.parse(w.sourceAt)<=864e5)||(p.lg==="nfl"&&(w.model!==policy.model||w.price!==f.price||w.metric!==NFL[p.k]?.[0]||w.distribution!==NFL[p.k]?.[1]))){skip("invalid_pair");continue;}
  lane.rows.push({...m,identity:[p.lg,p.eid,p.pid,p.k].join("|"),challenger:w.probability});
 }
 const reports={};
 for(const [lg,lane] of Object.entries(lanes)){
  const groups=new Map();for(const r of lane.rows){const a=groups.get(r.identity)||[];a.push(r);groups.set(r.identity,a);}
  const rows=[];for(const a of groups.values()){if(a.length===1)rows.push(a[0]);else lane.excluded.duplicate_market=(lane.excluded.duplicate_market||0)+a.length;}
  const policy=POLICIES[lg];
  reports[lg]={policy,...summary(rows,policy),excluded:lane.excluded,byMarket:Object.fromEntries([...new Set(rows.map(r=>r.market))].sort().map(k=>[k,summary(rows.filter(r=>r.market===k),policy)]))};
 }
 return {version:1,mode:"shadow_only",leagues:reports,promotion:"manual_only",limitations:["NBA and NHL reuse existing captured role experiments; MLB has no enabled challenger.","NFL fixed empirical volume/efficiency and beta-binomial conversion research; no snap, injury or game-script adjustment yet.","Only matched archived candidates with verified final outcomes; not an independent full-board ranking test.","No pooled promotion, production changes or additional provider requests."]};
}
