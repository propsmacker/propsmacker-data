// Bounded free-ESPN evidence recovery; independent of the player rotation pool.
export const LIMITS=Object.freeze({perTeam:2,perBuild:12,history:20,retryMs:12*36e5});
export function selectEvidenceJobs(teamId,history,evidence,attempts,now,remaining){
 const team=String(teamId),seen=new Set(),jobs=[];
 if(!Array.isArray(history)||!Number.isFinite(now)||!Number.isInteger(remaining)||remaining<=0)return jobs;
 for(const g of history.slice(0,LIMITS.history)){
  const eid=String(g?.eid||""),date=Date.parse(g?.d),key="nba"+team+"|"+eid;
  if(!/^\d+$/.test(team)||!/^\d+$/.test(eid)||seen.has(eid)||g.verifiedFinal!==true||!(date<=now-3*36e5&&date>=now-60*864e5))continue;
  seen.add(eid);
  if(evidence[key]?.version===1&&String(evidence[key].teamId)===team&&String(evidence[key].eventId)===eid&&Date.parse(evidence[key].gameTime)===date)continue;
  const last=attempts[key];
  if(Number.isFinite(last)&&now-last<LIMITS.retryMs)continue;
  jobs.push({key,teamId:team,eventId:eid,gameTime:g.d});
  if(jobs.length>=Math.min(LIMITS.perTeam,remaining))break;
 }
 return jobs;
}
