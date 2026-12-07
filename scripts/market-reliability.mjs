// Market-specific reliability diagnostics; no live scoring or automatic promotion.
import {row as marketRow} from "./evolution-market.mjs";
export const POLICY=Object.freeze({version:1,windowDays:42,minWarningDecisions:8,minWarningEvents:3,warningRate:.40,minReviewDecisions:60,minReviewEvents:15,minReviewDays:7,minNFLWeeks:4,goodRate:.55,strongRate:.65,minPrice:-130,maxPrice:130});
const finite=x=>typeof x==="number"&&Number.isFinite(x),mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null,round=x=>x===null?null:Math.round(x*1e6)/1e6;
const week=t=>Math.floor((t-Date.UTC(1970,0,5))/6048e5);
function metrics(rows,lg){
 const a=rows.filter(r=>r.y!==null),n=a.length,events=new Set(a.map(r=>r.event)).size,days=new Set(a.map(r=>r.day)).size,weeks=new Set(a.map(r=>week(r.decisionAt))).size;
 const hit=mean(a.map(r=>r.y)),breakEven=mean(a.map(r=>r.price)),roi=mean(rows.map(r=>r.y===null?0:r.y===1?1/r.price-1:-1)),brier=mean(a.map(r=>(r.baseline-r.y)**2)),marketBrier=mean(a.map(r=>(r.marketProb-r.y)**2));
 const enough=n>=POLICY.minReviewDecisions&&events>=POLICY.minReviewEvents&&(lg==="nfl"?weeks>=POLICY.minNFLWeeks:days>=POLICY.minReviewDays);
 const warning=n>=POLICY.minWarningDecisions&&events>=POLICY.minWarningEvents&&hit<POLICY.warningRate;
 // Diagnostic status only. Historical tier performance is not a validated prospective decision rule.
 const status=warning?"restriction_review":!enough?"collecting_data":hit<breakEven||roi<=0||brier>=marketBrier?"restriction_review":hit>=POLICY.strongRate?"strong_eligibility_review":hit>=POLICY.goodRate?"good_eligibility_review":"collecting_data";
 return {n,wins:a.filter(r=>r.y===1).length,losses:a.filter(r=>r.y===0).length,pushes:rows.length-n,events,days,weeks,hitRate:round(hit),meanBreakEven:round(breakEven),unitROI:round(roi),brier:round(brier),marketBrier:round(marketBrier),status};
}
export function marketReliability(pairs,asOf=new Date().toISOString()){
 const now=Date.parse(asOf);if(!finite(now))throw Error("invalid asOf");
 const excluded={},groups=new Map(),skip=k=>excluded[k]=(excluded[k]||0)+1;
 for(const [p,r] of pairs){
  if(!["nba","nfl","nhl","mlb"].includes(p?.lg)||!p.first||!p.k){skip("unsupported_or_missing");continue;}
  const f=p.first,when=Date.parse(f.at),v=r?.verification;
  if(!(when>=now-POLICY.windowDays*864e5&&when<now&&Date.parse(r?.at)<now&&Date.parse(v?.verifiedAt)<=now)){skip("outside_window_or_unavailable");continue;}
  if(v.version!==1||v.source!=="ESPN event summary + player gamelog"||v.final!==true||v.participation!=="boxscore_active"||Date.parse(v.verifiedAt)<Date.parse(r.at)){skip("unverified_final");continue;}
  if(!Number.isInteger(f.price)||Math.abs(f.price)<100||f.price<POLICY.minPrice||f.price>POLICY.maxPrice){skip("outside_price_band");continue;}
  const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(p.time));
  const m=marketRow(p,r,day);if(!m||!/^\d{4}-\d{2}-\d{2}$/.test(day)){skip("invalid_market_or_grade");continue;}
  if(p.features?.researchOnly===true){skip("research_only_not_recommendation");continue;}
  const rating=f.rating??p.rating??(finite(f.ai)?f.ai>=80?"Strong":f.ai>=65?"Good":"Lean":null);
  if(!["Strong","Good","Lean"].includes(rating)){skip("missing_rating");continue;}
  const key=[p.lg,p.eid,p.pid,p.k].join("|"),a=groups.get(key)||[];a.push({...m,rating});groups.set(key,a);
 }
 const markets={};
 for(const a of groups.values()){
  if(a.length!==1){excluded.duplicate_market=(excluded.duplicate_market||0)+a.length;continue;}
  const r=a[0],key=r.league+":"+r.market;(markets[key]||=[]).push(r);
 }
 return {version:1,mode:"shadow_only",asOf,policy:POLICY,byMarket:Object.fromEntries(Object.entries(markets).sort(([a],[b])=>a.localeCompare(b)).map(([key,rs])=>[key,{all:metrics(rs,rs[0].league),strong:metrics(rs.filter(r=>r.rating==="Strong"),rs[0].league),good:metrics(rs.filter(r=>r.rating==="Good"),rs[0].league),recommended:metrics(rs.filter(r=>r.rating!=="Lean"),rs[0].league)}])),excluded,promotion:"manual_only",limitations:["First observed matched prices, final verified grades, fixed standard price band; 42-day rolling history.","Small-sample warnings are temporary review triggers, not proof of market failure. Correlated outcomes and selection effects limit inference.","Separate Strong/Good historical cohorts; no automatic rating changes or reclassification of historical picks.","Research-only rows excluded; future prospective eligibility tests must preserve raw candidate ratings independently of any gate.","No additional provider requests."]};
}
