// Historical NFL opportunity share evidence, using already-fetched final ESPN box scores.
const id=x=>String(x??"");
const integer=x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0?x:typeof x==="string"&&/^\d+$/.test(x.trim())&&Number.isSafeInteger(Number(x))?Number(x):null;
const pair=x=>{const m=String(x??"").trim().match(/^(\d+)\/(\d+)$/);if(!m)return null;const a=integer(m[1]),b=integer(m[2]);return a!==null&&b!==null&&a<=b?[a,b]:null;};
const round=x=>Math.round(x*1e6)/1e6;
export function recordNFLShare(summary,teamId,eventId,gameTime,at=Date.now()){
 const t=id(teamId),e=id(eventId),d=Date.parse(gameTime),h=summary?.header,c=h?.competitions;
 if(!t||!e||!Number.isFinite(at)||!(d<=at-3*36e5)||id(h?.id)!==e||c?.length!==1||id(c[0]?.id)!==e||Date.parse(c[0]?.date)!==d)return null;
 const st=c[0].status?.type;if(st?.completed!==true||st.state!=="post"||!/^STATUS_FINAL(?:_|$)/.test(st.name||""))return null;
 const teams=(summary.boxscore?.teams||[]).filter(x=>id(x.team?.id)===t),players=(summary.boxscore?.players||[]).filter(x=>id(x.team?.id)===t);
 if(teams.length!==1||players.length!==1)return null;
 const teamStat=(name,parse)=>{const a=(teams[0].statistics||[]).filter(x=>x.name===name);return a.length===1?parse(a[0].displayValue):null;};
 const category=name=>{const a=(players[0].statistics||[]).filter(x=>x.name===name||x.type===name);return a.length===1?a[0]:null;};
 const extract=(cat,label)=>{const labels=cat?.labels||[],i=labels.indexOf(label);if(i<0||labels.lastIndexOf(label)!==i||!Array.isArray(cat.athletes)||!cat.athletes.length)return null;const out={};for(const a of cat.athletes){const p=id(a.athlete?.id),v=integer(a.stats?.[i]);if(!/^\d+$/.test(p)||Object.hasOwn(out,p)||v===null||a.didNotPlay===true||a.inactive===true)return null;out[p]=v;}return {values:out,sum:Object.values(out).reduce((s,v)=>s+v,0),total:integer(cat.totals?.[i])};};
 const rushing=extract(category("rushing"),"CAR"),receiving=extract(category("receiving"),"TGTS"),receptions=extract(category("receiving"),"REC");
 const carryTotal=teamStat("rushingAttempts",integer),passing=teamStat("completionAttempts",pair);
 const metrics={};
 if(rushing&&carryTotal>0&&rushing.sum===carryTotal&&(rushing.total===null||rushing.total===carryTotal))metrics.carry={denominator:carryTotal,method:"all_official_team_rushing_attempts",players:Object.fromEntries(Object.entries(rushing.values).map(([p,v])=>[p,{count:v,share:round(v/carryTotal)}]))};
 // Target share denominator is recorded targets, NOT all pass attempts. Require provider category total and complete reception reconciliation.
 if(receiving&&receptions&&passing&&receiving.total>0&&receiving.sum===receiving.total&&receiving.sum<=passing[1]&&receptions.sum===passing[0]&&Object.keys(receiving.values).length===Object.keys(receptions.values).length&&Object.entries(receptions.values).every(([p,v])=>Object.hasOwn(receiving.values,p)&&v<=receiving.values[p]))metrics.target={denominator:receiving.total,method:"all_recorded_team_receiver_targets",players:Object.fromEntries(Object.entries(receiving.values).map(([p,v])=>[p,{count:v,share:round(v/receiving.total)}]))};
 if(!Object.keys(metrics).length)return null;
 return {version:1,mode:"shadow_only",source:"ESPN final team and player box score",teamId:t,eventId:e,gameTime:new Date(d).toISOString(),t:at,metrics};
}
