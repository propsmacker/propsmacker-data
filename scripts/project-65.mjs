// PROJECT 65: immutable first-observation, matched-price, final-verified evaluation.
// Descriptive research only. No pick generation, production changes or provider requests.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {row as marketRow} from "./evolution-market.mjs";
import {evaluateUnified} from "./unified-intelligence.mjs";
export const POLICY=Object.freeze({version:1,target:.65,minDecisions:1000,minDays:30,minEvents:100,minSportDecisions:200,minSportDays:14,minSportEvents:30,minPrice:-130,maxPrice:130});
const finite=x=>typeof x==="number"&&Number.isFinite(x),round=x=>x===null?null:Math.round(x*1e6)/1e6,avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const group=(rows,key)=>{const m=new Map();for(const r of rows){const k=key(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return m};
const eventKey=r=>r.league+":"+r.event;
export function comparablePrice(n){return Number.isInteger(n)&&Math.abs(n)>=100&&n>=POLICY.minPrice&&n<=POLICY.maxPrice}
export function verifyEntry(pick,result,day){
 if(pick?.model!=="sim10k-v2")return {reason:"unsupported_model"};
 if(!["nba","nfl","nhl","mlb"].includes(pick.lg)||!/^\d{4}-\d{2}-\d{2}$/.test(day))return {reason:"invalid_identity"};
 if(pick.first?.top!==true)return {reason:"not_first_snapshot_top"};
 if(!comparablePrice(pick.first.price))return {reason:"outside_fixed_price_band"};
 if(!result)return {reason:"pending"};
 const v=result.verification;
 if(v?.version!==1||v.final!==true||v.participation!=="boxscore_active"||v.source!=="ESPN event summary + player gamelog"||!finite(Date.parse(v.verifiedAt))||Date.parse(v.verifiedAt)<Date.parse(result.at))return {reason:"unverified_final"};
 const r=marketRow(pick,result,day);
 if(!r)return {reason:"invalid_market_or_grade"};
 return {row:{...r,player:String(pick.pid),identity:[r.league,r.event,String(pick.pid),pick.k].join("|"),direction:pick.dir,line:pick.first.line,american:pick.first.price}};
}
// An event/day-block interval is diagnostic, not independent proof of future accuracy.
function dayInterval(rows){
 const blocks=[...group(rows.filter(r=>r.y!==null),r=>r.day).values()].map(a=>({n:a.length,w:a.filter(r=>r.y===1).length}));
 if(blocks.length<14)return null;
 let seed=650013;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 const draws=[];
 for(let i=0;i<2000;i++){let n=0,w=0;for(let j=0;j<blocks.length;j++){const b=blocks[Math.floor(rng()*blocks.length)];n+=b.n;w+=b.w}draws.push(w/n)}
 draws.sort((a,b)=>a-b);return{lower:round(draws[50]),upper:round(draws[1949])};
}
export function score(rows,{sport=false}={}){
 const settled=rows.filter(r=>r.y!==null),wins=settled.filter(r=>r.y===1).length,n=settled.length,days=group(settled,r=>r.day).size,events=group(settled,eventKey).size;
 const hitRate=n?wins/n:null,roi=avg(rows.map(r=>r.y===null?0:r.y===1?1/r.price-1:-1)),predicted=avg(settled.map(r=>r.baseline));
 const brier=avg(settled.map(r=>(r.baseline-r.y)**2)),marketBrier=avg(settled.map(r=>(r.marketProb-r.y)**2)),interval=dayInterval(rows);
 const enough=n>=(sport?POLICY.minSportDecisions:POLICY.minDecisions)&&days>=(sport?POLICY.minSportDays:POLICY.minDays)&&events>=(sport?POLICY.minSportEvents:POLICY.minEvents);
 // Never call an observed target reached a verified prediction of future performance.
 const status=!enough?"collecting_data":hitRate<POLICY.target?"below_target":roi<=0||!(brier<marketBrier)||!interval||interval.lower<POLICY.target?"target_observed_not_validated":"manual_review_candidate";
 return{decisions:n,wins,losses:n-wins,pushes:rows.length-n,days,events,hitRate:round(hitRate),meanPredicted:round(predicted),calibrationGap:round(predicted===null?null:predicted-hitRate),hypotheticalUnitROI:round(roi),brier:round(brier),marketBrier:round(marketBrier),dayBlock95:interval,status};
}
export function evaluate(entries){
 const excluded={},rows=[],bump=k=>excluded[k]=(excluded[k]||0)+1;
 for(const {pick,result,day} of entries){const v=verifyEntry(pick,result,day);if(v.row)rows.push(v.row);else bump(v.reason)}
 // Multiple lines/sides for the same player-event-market must not inflate the cohort.
 // Quarantine ambiguous groups instead of choosing the winning side after the event.
 const clean=[];
 for(const a of group(rows,r=>r.identity).values()){if(a.length!==1){for(const r of a)bump("duplicate_or_conflicting_market");continue}clean.push(a[0])}
 const sports=Object.fromEntries(["nba","nfl","nhl","mlb"].map(lg=>[lg,score(clean.filter(r=>r.league===lg),{sport:true})]));
 return{version:1,mode:"shadow_only",policy:POLICY,all:score(clean),byLeague:sports,excluded,review:"manual_only",limitations:["Fixed price band -130 through +130; a retrospective descriptive subset, not proof of improved forecasting.","First snapshot top status only; do not substitute later picks or count pushes as wins.","One record per league/event/player/stat; ambiguous groups excluded and reported.","Final boxscore verification and market checks required; excluded/pending counts must accompany any figures.","Day-block interval is approximate; correlated outcomes and changing coverage limit inference.","No automatic model promotion, no actual wagers, no extra API requests."]};
}
export function main(root=process.cwd(),{write=false}={}){
 const entries=[],log=path.join(root,"picks-log"),res=path.join(root,"picks-results");
 for(const file of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort():[]){
 const picks=JSON.parse(fs.readFileSync(path.join(log,file),"utf8")).picks||{},rp=path.join(res,file),grades=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
 for(const [key,pick] of Object.entries(picks))entries.push({pick,result:grades[key],day:file.slice(0,10)});
 }
 const report={updated:new Date().toISOString(),...evaluate(entries),unifiedIntelligence:evaluateUnified(entries)};
 if(write){fs.mkdirSync(path.join(root,"brain"),{recursive:true});fs.writeFileSync(path.join(root,"brain","project-65.json"),JSON.stringify(report,null,2)+"\n")}
 console.log(JSON.stringify(report,null,2));return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main(process.cwd(),{write:process.argv.includes("--write")});
