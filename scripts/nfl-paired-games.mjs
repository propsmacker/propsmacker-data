// Choose the latest two completed games for rotating teams. No player data persisted.
export function selectPairedGames(available,dataset,now=Date.now()){
 const normalize=x=>{const s=String(x||"").toUpperCase();return ({LA:"LAR",WSH:"WAS",JAC:"JAX",ARZ:"ARI",GNB:"GB",KAN:"KC",NWE:"NE",NOR:"NO",SFO:"SF",TAM:"TB"})[s]||s};
 const games=[...new Map(available.filter(g=>g.id!=null&&g.status_state==="final"&&Number.isFinite(Date.parse(g.date))&&now-Date.parse(g.date)>=12*36e5&&now-Date.parse(g.date)<=24*864e5).map(g=>[String(g.id),g])).values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||String(a.id).localeCompare(String(b.id)));
 const active=[...new Set((dataset.TP||[]).map(p=>normalize(p.t?.ab)).filter(Boolean))].sort();
 const pairs=active.map(ab=>({ab,games:games.filter(g=>[normalize(g.home_team?.abbreviation),normalize(g.visitor_team?.abbreviation)].includes(ab)).slice(0,2)})).filter(p=>p.games.length===2);
 // Move by two teams each UTC day; use a 16-day cycle for 32 teams.
 const day=Math.floor(now/864e5),start=pairs.length?(day*2)%pairs.length:0;
 const selected=pairs.length?Array.from({length:Math.min(2,pairs.length)},(_,i)=>pairs[(start+i)%pairs.length]):[];
 const chosen=[...new Map(selected.flatMap(p=>p.games).map(g=>[String(g.id),g])).values()];
 return {games:chosen.length?chosen:games.slice(0,3),pairedTeams:selected.map(p=>p.ab),eligibleTeams:pairs.length,rotationDay:day};
}
