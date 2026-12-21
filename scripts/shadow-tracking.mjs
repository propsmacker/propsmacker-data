// Quiet tracking (Dec 21, 2026). Shadow only: never shown on the site or used for picks.
//
// 1. BEST BET: a P$ Strong pick that a simple market model also likes. The market model starts from Hard
//    Rock's no-vig price, adds a game-spread (blowout) term, and is refit each day on earlier graded NBA props only.
//    "Agrees" = the model gives the pick's side positive expected value at Hard Rock's price.
//    Replay on held-out Dec 12-20: Strong + agrees 43-26 (62.3%, +8.2u); Strong + disagrees 131-92 (58.7%, +14.6u).
//    Forward tracking starts Dec 21. Flags use each pick's pregame snapshot (frozen at tip) and are saved once, never redone.
//
// 2. PINNACLE CHECK: does Pinnacle's sharp no-vig price agree with P$'s NBA picks? Uses the encrypted pregame
//    ledger (NFL_SHADOW_KEY). Only win/loss totals are published, never a Pinnacle price.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {LEDGER,ledgerKey,unseal} from "./pinnacle-ledger.mjs";

export const POLICY="best-bet-shadow-v1",START="2026-12-21",PIN_START="2026-12-14";
export const TYPE={points:"playertotals-points",totalRebounds:"playertotals-rebounds",assists:"playertotals-assists",pr:"playertotals-ptsreb",
  pa:"playertotals-ptsass",ra:"playertotals-assreb",pra:"playertotals-ptsassreb",threes:"playertotals-3pointers",steals:"playertotals-steals",
  blocks:"playertotals-blocks",stocks:"playertotals-stlblo"};
const fin=x=>typeof x==="number"&&Number.isFinite(x);
export const implied=a=>{const n=Number(a);if(!fin(n)||n===0)return null;return n<0?-n/(-n+100):100/(n+100)};
export const dec=a=>{const n=Number(a);return n<0?1+100/-n:1+n/100};
const lg=p=>{const q=Math.min(.999,Math.max(.001,p));return Math.log(q/(1-q))};
export const RT=ai=>ai>=80?"Strong":ai>=65?"Good":"Lean";
const units=(price,win)=>win?dec(price)-1:-1;

// ---- data ----
export function loadRows(dir=process.cwd()){
  const rows=[],logs=path.join(dir,"picks-log"),res=path.join(dir,"picks-results");
  for(const f of fs.readdirSync(logs).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()){
    const day=f.slice(0,10),log=JSON.parse(fs.readFileSync(path.join(logs,f),"utf8")).picks||{};
    const rf=path.join(res,f),results=fs.existsSync(rf)?JSON.parse(fs.readFileSync(rf,"utf8")).results||{}:{};
    for(const [key,p] of Object.entries(log)){
      if(p.lg!=="nba"||!["over","under"].includes(p.dir))continue;
      const last=p.last||{},po=implied(last.overOdds),pu=implied(last.underOdds),line=Number(last.line);
      if(po==null||pu==null||!fin(line))continue;
      const r=results[key]||{},v=Number(r.v);
      const first=p.first||{};
      rows.push({key,day,time:p.time,k:p.k,side:p.dir,hrName:p.hrName||null,line,price:Number(last.price),firstLine:Number(first.line??line),firstPrice:Number(first.price??last.price),overOdds:last.overOdds,underOdds:last.underOdds,
        fairO:po/(po+pu),spread:Number(p.features?.spread)||0,rating:RT(Number(last.ai)||0),
        result:["W","L"].includes(r.r)?r.r:null,overHit:fin(v)&&v!==line?v>line:null});
    }
  }
  return rows;
}
// ---- market model: logistic regression on [no-vig logit, |spread|/10], small ridge, Newton steps ----
export const feats=r=>[1,lg(r.fairO),Math.abs(r.spread)/10];
export function fitLogit(X,y,ridge=.5,iters=40){
  const k=X[0].length;let w=new Array(k).fill(0);w[1]=1;
  for(let it=0;it<iters;it++){
    const g=new Array(k).fill(0),H=Array.from({length:k},()=>new Array(k).fill(0));
    X.forEach((x,i)=>{const z=x.reduce((s,v,j)=>s+v*w[j],0),p=1/(1+Math.exp(-z)),q=p*(1-p);
      for(let a=0;a<k;a++){g[a]+=(p-y[i])*x[a];for(let b=0;b<k;b++)H[a][b]+=q*x[a]*x[b]}});
    for(let a=1;a<k;a++){g[a]+=ridge*(w[a]-(a===1?1:0));H[a][a]+=ridge}
    const step=solve(H,g);w=w.map((v,j)=>v-step[j]);
    if(Math.max(...step.map(Math.abs))<1e-8)break;
  }
  return w;
}
function solve(A,b){const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
  for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;[M[c],M[p]]=[M[p],M[c]];
    for(let r=0;r<n;r++)if(r!==c){const f=M[r][c]/M[c][c];for(let j=c;j<=n;j++)M[r][j]-=f*M[c][j]}}
  return M.map((r,i)=>r[n]/r[i]);}
export const pOver=(w,r)=>1/(1+Math.exp(-feats(r).reduce((s,v,j)=>s+v*w[j],0)));

// ---- 1. Best Bet flags (frozen once written) and their record ----
export function bestBet(rows,prev={},startDay=START,now=Date.now()){
  const flags={...(prev.flags||{})},models={...(prev.models||{})};
  const days=[...new Set(rows.filter(r=>r.day>=startDay).map(r=>r.day))].sort();
  for(const day of days){
    // Only after tip-off, so each flag uses the final pregame snapshot.
    const todo=rows.filter(r=>r.day===day&&!flags[r.key]&&r.rating!=="Lean"&&Date.parse(r.time)<=now);if(!todo.length)continue;
    const train=rows.filter(r=>r.day<day&&r.overHit!==null);if(train.length<500)continue;
    const w=models[day]?.w||fitLogit(train.map(feats),train.map(r=>r.overHit?1:0));
    models[day]={w:w.map(v=>Math.round(v*1e4)/1e4),trainedRows:train.length};
    for(const r of todo){const p=pOver(w,r),ps=r.side==="over"?p:1-p,ev=ps*dec(r.price)-1;
      flags[r.key]={day,rating:r.rating,side:r.side,agrees:ev>=0,bestBet:r.rating==="Strong"&&ev>=0,ev:Math.round(ev*1e4)/1e4}}
  }
  const rec={bestBet:[0,0,0],strongDisagree:[0,0,0],good:[0,0,0]};
  for(const r of rows){const f=flags[r.key];if(!f||!r.result)continue;
    const b=f.bestBet?"bestBet":f.rating==="Strong"?"strongDisagree":"good",t=rec[b];
    t[0]+=r.result==="W";t[1]+=r.result==="L";t[2]+=units(r.price,r.result==="W")}
  return {flags,models,record:tidy(rec)};
}
const tidy=rec=>Object.fromEntries(Object.entries(rec).map(([k,[w,l,u]])=>[k,{won:w,lost:l,hitRate:w+l?Math.round(1e3*w/(w+l))/10:null,units:Math.round(u*10)/10}]));

// ---- 2. Pinnacle check: aggregates only ----
// Line conversion (Dec 21, 2026): when Pinnacle's line differs from Hard Rock's by 1.5 or less, move Pinnacle's chance to
// Hard Rock's line. Points-type stats: normal with sd = 1.5 x sqrt(line); the rest: Poisson (their game-to-game swing is
// about sqrt(mean)). Both measured on this season's NBA game logs.
const WIDE=new Set(["points","pr","pa","pra"]),MAX_GAP=1.5;
const ncdf=z=>{const t=1/(1+.2316419*Math.abs(z)),d=.3989423*Math.exp(-z*z/2),q=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-q:q};
const nInv=p=>{let lo=-8,hi=8;for(let i=0;i<80;i++){const m=(lo+hi)/2;ncdf(m)<p?lo=m:hi=m}return (lo+hi)/2};
const poisOver=(lam,L)=>{let s=0,t=Math.exp(-lam);for(let k=0;k<=Math.floor(L);k++){s+=t;t*=lam/(k+1)}return 1-s};
export function convertOver(k,pOver,from,to){
  if(from===to)return pOver;
  if(!(pOver>0&&pOver<1)||Math.abs(from-to)>MAX_GAP+1e-9)return null;
  if(WIDE.has(k)){const sd=1.5*Math.sqrt(Math.max(from,1)),mu=from-sd*nInv(1-pOver);return 1-ncdf((to-mu)/sd)}
  let lo=1e-3,hi=Math.max(5,from*4);for(let i=0;i<80;i++){const m=(lo+hi)/2;poisOver(m,from)<pOver?lo=m:hi=m}
  return poisOver((lo+hi)/2,to);
}
export function pinFor(idx,r,line){
  const c=(idx.get(TYPE[r.k]+"|"+r.hrName)||[]).filter(x=>Math.abs(Date.parse(x.start)-Date.parse(r.time))<=3*36e5&&fin(x.pinnacle));
  if(!c.length)return null;
  const best=c.reduce((a,x)=>Math.abs(Number(x.line)-line)<Math.abs(Number(a.line)-line)?x:a);
  const p=convertOver(r.k,best.pinnacle,Number(best.line),line);
  return p==null?null:{over:p,exact:Number(best.line)===line,hardRock:Number(best.line)===line&&fin(best.hardRock)?best.hardRock:null};
}
export function pinnacleCheck(rows,ledgerRows,startDay=PIN_START,{flags={},now=Date.now()}={}){
  const idx=new Map();
  for(const r of Object.values(ledgerRows||{}))if(r&&r.name&&r.type){const k=r.type+"|"+r.name;(idx.get(k)||idx.set(k,[]).get(k)).push(r)}
  const rec={psAgree:[0,0,0],psDisagree:[0,0,0],valueVsPinnacle:[0,0,0]},clv={Strong:[],Good:[],bestBet:[]};
  let picks=0,matched=0,exact=0,converted=0;
  for(const r of rows){
    if(r.day<startDay||!r.hrName||!TYPE[r.k]||Date.parse(r.time)>now)continue;
    const pick=r.rating!=="Lean";if(pick)picks++;
    const m=pinFor(idx,r,r.line);
    if(m&&pick){matched++;m.exact?exact++:converted++}
    // Closing-line value: Pinnacle's near-tip fair chance vs the price P$ first posted the pick at.
    if(pick){const f=pinFor(idx,r,r.firstLine);if(f&&fin(r.firstPrice)){const ps=r.side==="over"?f.over:1-f.over,v=ps*dec(r.firstPrice)-1;clv[r.rating].push(v);if(flags[r.key]?.bestBet)clv.bestBet.push(v)}}
    if(!m||!r.result)continue;
    const pin=r.side==="over"?m.over:1-m.over,win=r.result==="W",u=units(r.price,win);
    const hrFair=r.side==="over"?r.fairO:1-r.fairO;
    const add=b=>{rec[b][0]+=win;rec[b][1]+=!win;rec[b][2]+=u};
    if(pick)add(pin>hrFair?"psAgree":"psDisagree");
    if(pin*dec(r.price)-1>=.02)add("valueVsPinnacle");
  }
  const sum=a=>a.length?{picks:a.length,avgClvPct:Math.round(1e3*a.reduce((s,v)=>s+v,0)/a.length)/10,beatClosePct:Math.round(1e3*a.filter(v=>v>0).length/a.length)/10}:{picks:0};
  return {picks,matched,matchedExact:exact,matchedConverted:converted,record:tidy(rec),closingLineValue:{Strong:sum(clv.Strong),Good:sum(clv.Good),bestBet:sum(clv.bestBet)}};
}

// ---- run ----
export function run({dir=process.cwd(),key=ledgerKey(),now=new Date().toISOString()}={}){
  const out=path.join(dir,"brain/best-bet-shadow.json"),prev=fs.existsSync(out)?JSON.parse(fs.readFileSync(out,"utf8")):{};
  const rows=loadRows(dir),bb=bestBet(rows,prev,START,Date.parse(now));
  const report={version:1,policy:POLICY,mode:"shadow_only",updated:now,startedOn:START,
    note:"Best Bet = P$ Strong pick that the market model also likes. Not shown on the site. Replay on held-out Dec 12-20: 43-26 (62.3%, +8.2u) vs other Strong 131-92 (58.7%, +14.6u).",
    record:bb.record,models:bb.models,flags:bb.flags};
  fs.writeFileSync(out,JSON.stringify(report,null,1)+"\n");
  let pin={status:"no_key"};
  const lf=path.join(dir,LEDGER);
  if(key&&fs.existsSync(lf)){try{const ledger=unseal(JSON.parse(fs.readFileSync(lf,"utf8")),key);pin={status:"ok",...pinnacleCheck(rows,ledger.rows,PIN_START,{flags:bb.flags,now:Date.parse(now)}),gameLinesSaved:Object.keys(ledger.games||{}).length}}catch(e){pin={status:"unreadable"}}}
  const pinOut={version:1,mode:"shadow_only",updated:now,startedOn:PIN_START,
    note:"NBA only. psAgree = P$ Strong/Good picks where Pinnacle's no-vig chance likes the pick's side more than Hard Rock's does. valueVsPinnacle = any logged prop whose Hard Rock price beats Pinnacle's fair chance by 2%+. closingLineValue = expected return of the price P$ first posted, judged by Pinnacle's near-tip fair chance (positive = beat the sharp close). Lines up to 1.5 apart are converted. Totals only; no prices.",
    ...pin};
  fs.writeFileSync(path.join(dir,"brain/pinnacle-shadow.json"),JSON.stringify(pinOut,null,1)+"\n");
  console.log("Best Bet record:",JSON.stringify(bb.record));
  console.log("Pinnacle check:",pin.status,pin.matched!=null?`${pin.matched} of ${pin.picks} P$ picks matched (${pin.matchedExact} exact, ${pin.matchedConverted} converted)`:"",JSON.stringify(pin.record||{}),JSON.stringify(pin.closingLineValue||{}),"games saved:",pin.gameLinesSaved??0);
  return {report,pinOut};
}
if(import.meta.url===pathToFileURL(process.argv[1]||"").href)run();
