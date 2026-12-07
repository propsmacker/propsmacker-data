// Preserve explicitly reported empty teams, not teams omitted by the provider.
// An empty list means no listed injuries, never confirmed player availability.
export function parseInjuryFeed(data,at){
 if(!Array.isArray(data?.injuries)||!Number.isFinite(at))return null;
 const byPlayer=Object.create(null),byTeam=Object.create(null),seen=new Set(),ambiguous=new Set();
 for(const team of data.injuries){
  const name=typeof team?.displayName==="string"?team.displayName.trim():"";
  if(!name)continue;
  if(seen.has(name)){ambiguous.add(name);delete byTeam[name];continue}
  seen.add(name);
  if(!Array.isArray(team.injuries))continue;
  const entries=[];
  let malformed=false;
  for(const item of team.injuries){
   const player=typeof item?.athlete?.displayName==="string"?item.athlete.displayName.trim():"";
   if(!player||typeof item.status!=="string"||!item.status.trim()){malformed=true;continue}
   const href=item.athlete?.links?.[0]?.href||"",id=(String(href).match(/id\/(\d+)/)||[])[1]||"";
   entries.push({n:player,s:item.status,id,...(typeof item.shortComment==="string"&&item.shortComment.trim()?{comment:item.shortComment.trim().slice(0,500)}:{})});
   byPlayer[player.toLowerCase()]={s:item.status,c:item.shortComment||""};
  }
  // An incomplete report is not reliable evidence that other players are unlisted.
  if(!malformed)byTeam[name]=entries;
 }
 for(const name of ambiguous)delete byTeam[name];
 return {t:at,byPlayer,byTeam};
}
