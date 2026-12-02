// Internal prospective NFL comparison. Encrypted ledger in public repo; aggregate output only.
import fs from "node:fs";
import path from "node:path";
import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import {feature as workload} from "./nfl-workload-shadow.mjs";
function comparisonCore(){
 const valid=x=>typeof x==="number"&&Number.isFinite(x);
 const prob=x=>valid(x)&&x>=0&&x<=1;
 const clamp=x=>Math.min(.99,Math.max(.01,x));
 const round=x=>Math.round(x*1000000)/1000000;
 const parse=x=>Date.parse(x);
 function capture(p,ctx,w,at){
  const f=p.first,l=p.last,t=parse(at),start=parse(p.time),last=parse(l?.at);
  if(p.lg!=="nfl"||!["over","under"].includes(p.dir)||!ctx||!w||![-1,0,1].includes(w.signal)||![-1,0,1].includes(ctx.offenseSignal)||ctx.event!==String(p.eid)||ctx.team!==p.team||ctx.pid!==String(p.pid)||!prob(l?.prob)||!valid(f?.line)||f.line!==l.line||p.line!==f.line||!(last<=t&&t-last<=6*36e5&&t<start)||!Number.isFinite(parse(f.at))||parse(f.at)>last)return null;
  // Injury reports do not prove absence. Only concordant concerns temper the
  // experimental probability toward 50%; missing/conflicting reports add no adjustment.
  const sign=p.dir==="over"?1:-1;
  const base=l.prob,work=clamp(base+.03*w.signal*sign);
  const snap=clamp(work+.03*ctx.offenseSignal*sign);
  const combined=ctx.injury==="agreement_on_concern"?clamp(.5+.8*(snap-.5)):snap;
  return {version:1,at,game:p.time,line:f.line,dir:p.dir,event:String(p.eid),stat:p.k,base,work,snap,combined};
 }
 function grade(c,p,r){
  if(!c||c.version!==1||!p||!r||!["W","L"].includes(r.r)||!valid(r.v)||!valid(c.line)||r.v===c.line||c.line!==p.first?.line||c.dir!==p.dir||c.event!==String(p.eid)||!([c.base,c.work,c.snap,c.combined].every(prob))||!(parse(c.at)<parse(c.game)&&parse(c.at)<parse(p.time)&&parse(p.time)<parse(r.at)))return null;
  const y=Number(c.dir==="over"?r.v>c.line:r.v<c.line);
  if((y?"W":"L")!==r.r)return null;
  return {event:c.event,week:Math.floor((parse(c.game)-Date.UTC(1970,0,5))/6048e5),stat:c.stat,y,...Object.fromEntries(["base","work","snap","combined"].map(k=>[k,(c[k]-y)**2]))};
 }
 function report(rows,captured){
  const sum=rs=>{const n=rs.length;return {n,events:new Set(rs.map(r=>r.event)).size,weeks:new Set(rs.map(r=>r.week)).size,...Object.fromEntries(["base","work","snap","combined"].map(k=>[k+"Brier",n?round(rs.reduce((s,r)=>s+r[k],0)/n):null]))}};
  const all=sum(rows);
  return {version:1,mode:"shadow_only",captured,all,byStat:Object.fromEntries([...new Set(rows.map(r=>r.stat))].sort().map(k=>[k,sum(rows.filter(r=>r.stat===k))])),status:all.n>=100&&all.events>=15&&all.weeks>=3?"manual_review_required":"collecting_data",notes:["Matched cohorts, fixed experimental weights, lower Brier is better.","No provider raw records retained; no live scoring changes.","Grades use existing ESPN grader; correlated picks and limited rotating coverage constrain inference.","No retroactive features; no automatic promotion."]};
 }
 return {capture,grade,report};
}
export const {capture,grade,report}=comparisonCore();
function secret(){
 const s=process.env.NFL_SHADOW_KEY?.trim();
 if(!s||!/^[0-9a-fA-F]{64}$/.test(s))throw Error("NFL_SHADOW_KEY must be 64 hexadecimal characters");
 return Buffer.from(s,"hex");
}
export function seal(value,key){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
 const body=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
 return {version:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),body:body.toString("base64")};
}
export function unseal(record,key){
 if(record.version!==1)throw Error("Unknown encrypted ledger version");
 const decipher=createDecipheriv("aes-256-gcm",key,Buffer.from(record.iv,"base64"));decipher.setAuthTag(Buffer.from(record.tag,"base64"));
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(record.body,"base64")),decipher.final()]).toString("utf8"));
}
export function runComparison(data,contexts,at,root=process.cwd()){
 const key=secret(),dir=path.join(root,"brain"),file=path.join(dir,"nfl-context-ledger.enc.json"),log=path.join(root,"picks-log"),results=path.join(root,"picks-results");
 fs.mkdirSync(dir,{recursive:true});
 const ledger=fs.existsSync(file)?unseal(JSON.parse(fs.readFileSync(file,"utf8")),key):{};
 const contextMap=new Map(contexts.map(x=>[x.event+"|"+x.pid,x])),rows=[];
 let added=0;
 for(const name of fs.existsSync(log)?fs.readdirSync(log).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)):[]){
  const picks=JSON.parse(fs.readFileSync(path.join(log,name),"utf8")).picks||{},rp=path.join(results,name),grades=fs.existsSync(rp)?JSON.parse(fs.readFileSync(rp,"utf8")).results||{}:{};
  for(const [id,p] of Object.entries(picks)){
   if(p.lg!=="nfl")continue;
   const k=name+"|"+id;
   if(!ledger[k]){
    const c=capture(p,contextMap.get(String(p.eid)+"|"+String(p.pid)),workload(p,data,at),at);
    if(c){ledger[k]=c;added++}
   }
   const r=grade(ledger[k],p,grades[id]);if(r)rows.push(r);
  }
 }
 if(added||!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(seal(ledger,key))+"\n");
 const summary={updated:at,newCaptures:added,...report(rows,Object.keys(ledger).length)};
 fs.writeFileSync(path.join(dir,"nfl-context-shadow.json"),JSON.stringify(summary,null,2)+"\n");
 return summary;
}
