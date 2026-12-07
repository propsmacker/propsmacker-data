// Optional NBA box-score usage evidence; no network calls or live scoring.
const id=x=>String(x??"");
const int=x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0?x:typeof x==="string"&&/^\d+$/.test(x.trim())&&Number.isSafeInteger(Number(x))?Number(x):null;
const attempts=x=>{const m=String(x??"").trim().match(/^(\d+)-(\d+)$/);if(!m)return null;const a=int(m[1]),b=int(m[2]);return a!==null&&b!==null&&a<=b?b:null;};
const round=x=>Math.round(x*1e6)/1e6;
export function teamUsageEvidence(summary,box){
 if(!box||box.version!==1||!box.players)return null;
 const t=id(box.teamId),e=id(box.eventId),header=summary?.header,comp=header?.competitions;
 if(!t||!e||id(header?.id)!==e||comp?.length!==1||id(comp[0]?.id)!==e||comp[0].status?.type?.completed!==true||comp[0].status?.type?.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(comp[0].status?.type?.name||""))return null;
 const teamRows=(summary.boxscore?.teams||[]).filter(x=>id(x.team?.id)===t);
 const playerRows=(summary.boxscore?.players||[]).filter(x=>id(x.team?.id)===t);
 if(teamRows.length!==1||playerRows.length!==1)return null;
 const stats=teamRows[0].statistics||[];
 const get=(name,parse)=>{const hits=stats.filter(x=>x.name===name);return hits.length===1?parse(hits[0].displayValue):null;};
 const fga=get("fieldGoalsMade-fieldGoalsAttempted",attempts),fta=get("freeThrowsMade-freeThrowsAttempted",attempts),tov=get("turnovers",int);
 if([fga,fta,tov].some(v=>v===null)||fga===0)return null;
 const cats=(playerRows[0].statistics||[]).filter(x=>Array.isArray(x.labels)&&["MIN","FG","FT","TO"].every(k=>x.labels.filter(v=>v===k).length===1));
 if(cats.length!==1)return null;
 const cat=cats[0],idx=k=>cat.labels.indexOf(k),rows={};
 for(const a of cat.athletes||[]){
  const p=id(a.athlete?.id);if(!Object.hasOwn(box.players,p))continue;
  if(Object.hasOwn(rows,p)||a.didNotPlay===true||a.inactive===true)return null;
  const f=attempts(a.stats?.[idx("FG")]),ft=attempts(a.stats?.[idx("FT")]),to=int(a.stats?.[idx("TO")]);
  if([f,ft,to].some(v=>v===null))return null;
  const raw=String(a.stats?.[idx("MIN")]??"").trim();
  // ESPN may display minutes rounded to whole minutes; exact seconds get no rounding allowance.
  const roundingAllowance=/^\d+$/.test(raw)?.5:0;
  rows[p]={fga:f,fta:ft,tov:to,roundingAllowance};
 }
 const players=Object.keys(box.players);
 if(players.length!==Object.keys(rows).length||players.some(p=>!Object.hasOwn(rows,p)))return null;
 const total=k=>Object.values(rows).reduce((s,v)=>s+v[k],0);
 if(total("fga")!==fga||total("fta")!==fta||total("tov")!==tov)return null;
 const observed=Object.values(box.players).reduce((s,m)=>s+m,0),teamMinutes=240+25*Math.max(0,Math.round((observed-240)/25));
 const roundingAllowance=total("roundingAllowance");
 const period=comp[0].status?.period;
 if(Number.isInteger(period)&&(period<4||teamMinutes!==240+25*(period-4)))return null;
 if(teamMinutes>340||Math.abs(observed-teamMinutes)>Math.min(8,roundingAllowance)+1e-6)return null;
 const teamOpp=fga+.44*fta+tov;
 const usage={};
 for(const p of players){const m=box.players[p],r=rows[p],v=100*(r.fga+.44*r.fta+r.tov)*(teamMinutes/5)/(m*teamOpp);if(!(m>0&&m<=teamMinutes/5)||!Number.isFinite(v)||v<0||v>100)return null;usage[p]={fga:r.fga,fta:r.fta,tov:r.tov,minutes:m,estimatedUSGPct:round(v)};}
 return {version:1,source:"ESPN final team and player box score",method:"box_score_usg_estimate",teamMinutes,observedPlayerMinutes:round(observed),minuteRoundingAllowance:roundingAllowance,fga,fta,tov,players:usage};
}
