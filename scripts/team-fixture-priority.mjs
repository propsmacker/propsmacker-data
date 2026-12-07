// NFL team pools are shared, but a player must be attached to the nearest upcoming fixture.
// Keep existing other-sport behavior until their multi-fixture handling is validated.
export function selectTeamFixtures(teams,league,now){
 const grouped=new Map();
 for(const team of teams){const a=grouped.get(team.id)||[];a.push(team);grouped.set(team.id,a);}
 return [...grouped.values()].map(rows=>{
  if(league!=="nfl")return rows.at(-1);
  const future=rows.filter(t=>t.live!==true&&Number.isFinite(Date.parse(t.time))&&Date.parse(t.time)>now).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)||String(a.eid).localeCompare(String(b.eid)));
  return future[0]||rows.at(-1);
 });
}
