// Phase 3: zero-request market weight and pregame line movement research.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
function marketCore(){
 const weights=[0,.25,.5,.75,1], finite=x=>typeof x==="number"&&Number.isFinite(x), rate=x=>finite(x)&&x>=0&&x<=1, avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null, round=x=>x===null?null:Math.round(x*1e6)/1e6, imp=a=>finite(a)&&Math.abs(a)>=100?(a<0?-a/(-a+100):100/(a+100)):null;
 function fair(f,dir){
  const o=imp(f?.overOdds),u=imp(f?.underOdds);
  return o===null||u===null?null:(dir==="under"?u:o)/(o+u);
 }
 function row(p,r,day){
  if(p?.model!=="sim10k-v2"||!["over","under"].includes(p.dir)||!p.eid||!p.pid||!p.k)return null;
  const f=p.first,x=p.features||{},l=p.last,t=Date.parse(p.time);
  if(!f||!r||!["W","L","P"].includes(r.r)||!rate(f.prob)||!finite(f.line)||f.line!==p.line||x.hasBook!==true||x.bookLineMatches!==true||!finite(r.v)||!(Date.parse(f.at)<t&&t<Date.parse(r.at)))return null;
  const market=fair(f,p.dir),price=imp(f.price),selected=p.dir==="under"?f.underOdds:f.overOdds;
  if(market===null||price===null||f.price!==selected||!rate(p.fair)||Math.abs(p.fair-market)>1e-6||!rate(p.prob)||Math.abs(p.prob-f.prob)>1e-6)return null;
  const raw=2*f.prob-market; // sim10k-v2 uses exactly 50/50 market + simulation.
  if(raw< -1e-8||raw>1+1e-8)return null;
  const y=r.v===f.line?null:Number(p.dir==="over"?r.v>f.line:r.v<f.line);
  if((y===null?"P":y?"W":"L")!==r.r)return null;
  let movement=null,priceMove=null,lastAgeMinutes=null;
  if(l&&finite(l.line)&&Date.parse(f.at)<Date.parse(l.at)&&Date.parse(l.at)<t){
   movement=(p.dir==="over"?1:-1)*(l.line-f.line);
   lastAgeMinutes=(t-Date.parse(l.at))/60000;
   if(l.line===f.line){const m=fair(l,p.dir);if(m!==null)priceMove=m-market;}
  }
  return {day,decisionAt:Date.parse(f.at),gradedAt:Date.parse(r.at),league:p.lg,market:p.k,event:String(p.eid),y,marketProb:market,raw:Math.max(0,Math.min(1,raw)),baseline:f.prob,price,top:f.top===true,movement,priceMove,lastAgeMinutes};
 }
 const forecast=(r,w)=>r.marketProb*(1-w)+r.raw*w;
 function metrics(rs,w){
  const decided=rs.filter(r=>r.y!==null);
  const loss=r=>(forecast(r,w)-r.y)**2;
  const byEvent=new Map();
  for(const r of decided){const key=r.league+":"+r.event;const a=byEvent.get(key)||[];a.push(loss(r));byEvent.set(key,a)}
  return{n:decided.length,events:byEvent.size,brier:round(avg(decided.map(loss))),eventWeightedBrier:round(avg([...byEvent.values()].map(avg))),meanProbability:round(avg(decided.map(r=>forecast(r,w)))),actual:round(avg(decided.map(r=>r.y)))};
 }
 function walkForward(rs){
  const days=[...new Set(rs.map(r=>r.day))].sort(),preds=[];
  for(let i=14;i<days.length;i++){
   const test=rs.filter(r=>r.day===days[i]&&r.y!==null),cutoff=Math.min(...test.map(r=>r.decisionAt));
   const train=rs.filter(r=>r.day<days[i]&&r.y!==null&&r.gradedAt<cutoff);
   if(train.length<200||new Set(train.map(r=>r.league+":"+r.event)).size<30||!test.length)continue;
   const best=[...weights].sort((a,b)=>metrics(train,a).eventWeightedBrier-metrics(train,b).eventWeightedBrier||Math.abs(a-.5)-Math.abs(b-.5))[0];
   for(const r of test)preds.push({...r,loss:(forecast(r,best)-r.y)**2,base:(r.baseline-r.y)**2,chosen:best});
  }
  const events=new Map();for(const r of preds){const key=r.league+":"+r.event,a=events.get(key)||[];a.push(r.base-r.loss);events.set(key,a)}
  const nDays=new Set(preds.map(r=>r.day)).size;
  return{n:preds.length,days:nDays,events:events.size,baselineBrier:round(avg(preds.map(r=>r.base))),challengerBrier:round(avg(preds.map(r=>r.loss))),eventWeightedImprovement:round(avg([...events.values()].map(avg))),selectedWeights:Object.fromEntries(weights.map(w=>[w,preds.filter(r=>r.chosen===w).length])),status:preds.length>=200&&events.size>=30&&nDays>=7?"manual_review_required":"collecting_data"};
 }
 function summarize(rs){
  const moves=rs.filter(r=>r.movement!==null),same=moves.filter(r=>r.priceMove!==null),decided=rs.filter(r=>r.y!==null);
  return{n:rs.length,days:new Set(rs.map(r=>r.day)).size,weights:Object.fromEntries(weights.map(w=>[w,metrics(rs,w)])),walkForward:walkForward(rs),firstSnapshot:{decided:decided.length,pushes:rs.length-decided.length,historicalUnitReturn:round(avg(rs.map(r=>r.y===null?0:r.y?1/r.price-1:-1)))},lastObservedPregame:{n:moves.length,lineMovedInFavor:moves.filter(r=>r.movement>0).length,lineMovedAgainst:moves.filter(r=>r.movement<0).length,unchangedLine:moves.filter(r=>r.movement===0).length,sameLinePriceComparisons:same.length,meanNoVigProbabilityChange:round(avg(same.map(r=>r.priceMove))),medianMinutesBeforeStart:moves.length?round([...moves.map(r=>r.lastAgeMinutes)].sort((a,b)=>a-b)[Math.floor(moves.length/2)]):null}};
 }
 function evaluate(entries){
  const rows=[],excluded={pending:0,invalidOrUnsupported:0};
  for(const {pick,result,day} of entries){
   if(pick?.model!=="sim10k-v2")continue;
   if(!result){excluded.pending++;continue}
   if(typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day)){excluded.invalidOrUnsupported++;continue}
   const r=row(pick,result,day);if(r)rows.push(r);else excluded.invalidOrUnsupported++;
  }
  return{version:1,mode:"shadow_only",all:summarize(rows),top:summarize(rows.filter(r=>r.top)),byLeague:Object.fromEntries([...new Set(rows.map(r=>r.league))].sort().map(k=>[k,summarize(rows.filter(r=>r.league===k))])),excluded,limitations:["Only Hard Rock no-vig prices; Pinnacle comparison remains separate and opt-in.","Reconstructs raw simulation probability only for verified sim10k-v2 50/50 blend.","Fixed weights are retrospective comparisons, not independent validation; walk-forward uses earlier days only.","Latest observed pregame quote is not guaranteed to be the closing quote.","Historical unit return is a descriptive equal-unit hypothetical on archived candidates, not actual returns; correlated outcomes and existing grade quality limit inference.","No automatic model promotion; no extra API requests."]};
 }
 return {row,evaluate,walkForward};
}
export const {row,evaluate,walkForward}=marketCore();
export function main(root=process.cwd()){
 const entries=[],log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(results,file),graded=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};for(const [key,pick] of Object.entries(picks))entries.push({pick,result:graded[key],day:file.slice(0,10)});}
 const report={updated:new Date().toISOString(),...evaluate(entries)};
 fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","evolution-market.json"),JSON.stringify(report,null,2)+"\n");
 console.log("Evolution market: "+report.all.n+" eligible paired candidates; "+report.all.walkForward.status);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
