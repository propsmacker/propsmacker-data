// Aggregate NFL usage and injury coverage diagnostics only; no model changes.
export function roleAudit(dataset,games,stats,snaps,injuries,now=Date.now(),onPlayer=()=>{}){
 const name=x=>String(x||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]/g,"");
 const team=x=>{const s=String(x||"").toUpperCase();return ({LA:"LAR",WSH:"WAS",JAC:"JAX",ARZ:"ARI",GNB:"GB",KAN:"KC",NWE:"NE",NOR:"NO",SFO:"SF",TAM:"TB"})[s]||s};
 const valid=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=100;
 const status=x=>{const s=String(x||"").toLowerCase().trim();return /^(out|injured reserve|ir|physically unable to perform|pup|reserve\/pup)$/.test(s)?"unavailable":s==="doubtful"?"doubtful":s==="questionable"?"questionable":null};
 const index=(arr,key)=>{const m=new Map();for(const r of arr){const k=key(r);if(k)m.set(k,[...(m.get(k)||[]),r])}return m};
 const single=a=>a?.length===1?a[0]:null;
 const pname=p=>name([p?.first_name,p?.last_name].join(" "));
 const sn=index(snaps,r=>r.game?.status_state==="final"&&r.player?.id&&r.team?.abbreviation?r.game.id+"|"+r.player.id+"|"+team(r.team.abbreviation):null);
 const st=index(stats,r=>r.game?.status_state==="final"&&r.player?.id?r.game.id+"|"+pname(r.player)+"|"+team(r.team?.abbreviation):null);
 const inj=index(injuries,r=>pname(r.player)+"|"+team(r.player?.team?.abbreviation));
 const out={players:0,offenseRows:0,defenseRows:0,offenseRole:{comparable:0,up:0,down:0,stable:0},defenseRole:{comparable:0,up:0,down:0,stable:0},injuries:{recentProviderReports:0,bothRecognized:0,agree:0,disagree:0,unknownOrUnmatched:0}};
 const seen=new Set();
 for(const p of dataset.TP||[]){
  if(!p.id||seen.has(String(p.id)))continue;seen.add(String(p.id));out.players++;
  const ab=team(p.t?.ab),history=[];
  if(!ab||!p.n)continue;
  for(const row of p.g||[]){
   const dt=Date.parse(row.d),opp=team(row.o);if(!Number.isFinite(dt)||dt>now-12*36e5||dt<now-24*864e5||!opp||!["h","a"].includes(row.h))continue;
   const g=single(games.filter(g=>g.status_state==="final"&&Math.abs(Date.parse(g.date)-dt)<=3*36e5&&team(g.home_team?.abbreviation)===(row.h==="h"?ab:opp)&&team(g.visitor_team?.abbreviation)===(row.h==="h"?opp:ab)));
   if(!g)continue;
   const s=single(st.get(g.id+"|"+name(p.n)+"|"+ab));if(!s)continue;
   const n=single(sn.get(g.id+"|"+s.player.id+"|"+ab));if(!n||history.some(h=>h.id===g.id))continue;
   history.push({id:g.id,dt,offense:n.offense_snap_pct,defense:n.defense_snap_pct});
  }
  history.sort((a,b)=>b.dt-a.dt);
  let offenseSignal=null;
  const recentDates=[...new Set((p.g||[]).map(r=>Date.parse(r.d)).filter(t=>Number.isFinite(t)&&t<=now-12*36e5))].sort((a,b)=>b-a).slice(0,2);
  for(const side of ["offense","defense"]){
   const rows=history.filter(h=>valid(h[side]));out[side+"Rows"]+=rows.length;
   if(rows.length<2)continue;
   const latest=rows[0][side],prior=rows[1][side];if(Math.max(latest,prior)<15)continue;
   const delta=latest-prior,group=out[side+"Role"];
   if(side==="offense"&&recentDates.length===2&&rows[0].dt===recentDates[0]&&rows[1].dt===recentDates[1])offenseSignal=delta>=10?1:delta<=-10?-1:0;group.comparable++;group[delta>=10?"up":delta<=-10?"down":"stable"]++;
  }
  const ir=single((inj.get(name(p.n)+"|"+ab)||[]).filter(r=>{const d=Date.parse(r.date);return Number.isFinite(d)&&d<=now&&now-d<=7*864e5}));
  const b=status(ir?.status);if(b)out.injuries.recentProviderReports++;
  const espn=dataset.INJ,age=now-Number(espn?.t);
  const es=age>=0&&age<=24*36e5?single((espn.byTeam?.[p.t?.name]||[]).filter(x=>String(x.id)===String(p.id)||(!x.id&&name(x.n)===name(p.n)))):null;
  const a=status(es?.s);
  if(a&&b){out.injuries.bothRecognized++;out.injuries[a===b?"agree":"disagree"]++}else out.injuries.unknownOrUnmatched++;
  onPlayer({pid:String(p.id),event:String(p.t?.eid||""),team:p.t?.ab,offenseSignal,injury:a&&b?(a===b?"agreement_on_concern":"conflict"):"unknown"});
 }
 return out;
}
