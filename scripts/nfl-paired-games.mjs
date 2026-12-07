// Choose the latest two completed games for rotating teams. No player data persisted.
export function selectPairedGames(available,dataset,now=Date.now()){
 const normalize=x=>{const s=String(x||"").toUpperCase();return ({LA:"LAR",WSH:"WAS",JAC:"JAX",ARZ:"ARI",GNB:"GB",KAN:"KC",NWE:"NE",NOR:"NO",SFO:"SF",TAM:"TB"})[s]||s};
 const games=[...new Map(available.filter(g=>g.id!=null&&g.status_state==="final"&&Number.isFinite(Date.parse(g.date))&&now-Date.parse(g.date)>=12*36e5&&now-Date.parse(g.date)<=24*864e5).map(g=>[String(g.id),g])).values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||String(a.id).localeCompare(String(b.id)));
 const active=[...new Set((dataset.TP||[]).map(p=>normalize(p.t?.ab)).filter(Boolean))].sort();
 const pairs=active.map(ab=>({ab,games:games.filter(g=>[normalize(g.home_team?.abbreviation),normalize(g.visitor_team?.abbreviation)].includes(ab)).slice(0,2)})).filter(p=>p.games.length===2);
 // Move by two teams each UTC day; use a 16-day cycle for 32 teams.
 const day=Math.floor(now/864e5),start=pairs.length?(day*2)%pairs.length:0;
 const rotated=pairs.length?Array.from({length:pairs.length},(_,i)=>pairs[(start+i)%pairs.length]):[];
 // Prioritize the next kickoff within 12 hours, then retain normal rotation.
 // Select at most two teams and four historical games, as before.
 const imminent=new Map();
 for(const p of dataset.TP||[]){
  const ab=normalize(p.t?.ab),kickoff=Date.parse(p.t?.time);
  if(ab&&p.t?.live!==true&&kickoff>now&&kickoff-now<=12*36e5)imminent.set(ab,Math.min(kickoff,imminent.get(ab)??Infinity));
 }
 const selected=rotated.map((p,i)=>({p,i})).sort((a,b)=>(imminent.get(a.p.ab)??Infinity)-(imminent.get(b.p.ab)??Infinity)||a.i-b.i).slice(0,2).map(x=>x.p);
 const chosen=[...new Map(selected.flatMap(p=>p.games).map(g=>[String(g.id),g])).values()];
 return {games:chosen.length?chosen:games.slice(0,3),pairedTeams:selected.map(p=>p.ab),eligibleTeams:pairs.length,rotationDay:day};
}
