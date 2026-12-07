// Bounded, research-only historical usage recovery; no paid API.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {recordBox} from "./evolution-redistribution.mjs";
import {recordNFLShare} from "./nfl-team-share.mjs";
export const LIMITS=Object.freeze({eventsPerLeague:3,retryMs:12*36e5,historyDays:60});
const id=x=>String(x??"");
export function jobsFor(lg,d,boxes,attempts,now){
 if(!["nba","nfl"].includes(lg)||d?.league!==lg||!(Date.parse(d.generatedAt)<=now&&now-Date.parse(d.generatedAt)<=6*36e5))return [];
 const events=new Map();
 for(const [team,h] of Object.entries(d.gameHistory||{})){
  if(!/^\d+$/.test(team)||h?.generatedAt!==d.generatedAt)continue;
  for(const g of h.games||[]){
   const e=id(g.eid),t=Date.parse(g.d),key=lg+team+"|"+e;
   if(!/^\d+$/.test(e)||g.verifiedFinal!==true||!(t<=now-3*36e5&&t>=now-LIMITS.historyDays*864e5))continue;
   const b=boxes[key],matched=b?.version===1&&id(b.teamId)===team&&id(b.eventId)===e&&Date.parse(b.gameTime)===t;
   if(matched&&(lg==="nba"?b.usage:b.metrics?.carry&&b.metrics?.target))continue;
   const last=attempts[key];if(Number.isFinite(last)&&now-last<LIMITS.retryMs)continue;
   const group=events.get(e)||{eventId:e,gameTime:g.d,time:t,teams:new Map(),ambiguous:false};
   if(group.time!==t)group.ambiguous=true;
   group.teams.set(team,{teamId:team,key});events.set(e,group);
  }
 }
 return [...events.values()].filter(g=>!g.ambiguous&&g.teams.size<=2).sort((a,b)=>b.time-a.time||a.eventId.localeCompare(b.eventId)).slice(0,LIMITS.eventsPerLeague).map(({eventId,gameTime,teams})=>({eventId,gameTime,teams:[...teams.values()]}));
}
export function recoverRecord(lg,summary,job,old,at){
 if(Date.parse(summary?.header?.competitions?.[0]?.date)!==Date.parse(job.gameTime))return null;
 const next=(lg==="nba"?recordBox:recordNFLShare)(summary,job.teamId,job.eventId,job.gameTime,at);
 if(!next)return null;
 if(lg==="nba")return next.usage?next:null;
 // Do not discard previously verified partial evidence if the provider omits a category.
 const match=old?.version===1&&id(old.teamId)===job.teamId&&id(old.eventId)===job.eventId&&Date.parse(old.gameTime)===Date.parse(job.gameTime);
 return {...next,metrics:{...(match?old.metrics:{}),...next.metrics}};
}
export async function main(root=process.cwd(),now=Date.now()){
 const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),"utf8"));
 const write=(p,d)=>{const dest=path.join(root,p),tmp=dest+".usage-tmp";fs.writeFileSync(tmp,JSON.stringify(d));fs.renameSync(tmp,dest);};
 const cache=read("player-cache.json");cache.usageRecoveryAttempts||={};
 const report={version:1,mode:"shadow_only",updated:new Date(now).toISOString(),leagues:{}};
 for(const lg of ["nba","nfl"]){
  const d=read("player-data/"+lg+".json"),field=lg==="nba"?"redistributionBoxes":"nflShareBoxes",out=lg==="nba"?"brain/redistribution-history.json":"brain/nfl-share-history.json";
  const boxes=cache[field]||={},jobs=jobsFor(lg,d,boxes,cache.usageRecoveryAttempts,now),stats={requests:0,updated:0,failed:0};
  for(const j of jobs){
   for(const team of j.teams)cache.usageRecoveryAttempts[team.key]=now;
   stats.requests++;
   try{
    const response=await fetch("https://site.api.espn.com/apis/site/v2/sports/"+(lg==="nba"?"basketball/nba":"football/nfl")+"/summary?event="+j.eventId,{signal:AbortSignal.timeout(6000)});
    if(!response.ok)throw Error("HTTP "+response.status);
    const summary=await response.json();
    for(const team of j.teams){const next=recoverRecord(lg,summary,{...team,eventId:j.eventId,gameTime:j.gameTime},boxes[team.key],Date.now());if(next){boxes[team.key]=next;stats.updated++;}else stats.failed++;}
   }catch(e){stats.failed+=j.teams.length;console.warn("Usage recovery",lg,j.eventId,e.message);}
  }
  // Publish only the research evidence, with the same dataset generation stamp.
  const all=Object.values(boxes).filter(b=>Date.parse(b.gameTime)>=now-LIMITS.historyDays*864e5);
  stats.boxes=all.length;stats.complete=all.filter(b=>lg==="nba"?b.usage:b.metrics?.carry&&b.metrics?.target).length;
  report.leagues[lg]=stats;
  if(jobs.length)write(out,{version:1,...(lg==="nfl"?{mode:"shadow_only"}:{}),generatedAt:d.generatedAt,boxes:all});
 }
 for(const [key,t] of Object.entries(cache.usageRecoveryAttempts))if(!Number.isFinite(t)||now-t>60*864e5)delete cache.usageRecoveryAttempts[key];
 write("player-cache.json",cache);write("brain/usage-recovery-health.json",report);console.log(JSON.stringify(report));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main();
