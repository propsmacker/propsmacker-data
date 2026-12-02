// Limited app-specific research context, not a raw provider feed.
export function researchContext(contexts,dataset,at){
 const now=Date.parse(at),sourceAt=Date.parse(dataset?.generatedAt);
 if(!Number.isFinite(now)||!Number.isFinite(sourceAt)||sourceAt>now||now-sourceAt>24*36e5)return {version:1,updated:at,players:{}};
 const players={},seen=new Set();
 for(const c of contexts){
  const key=c.event+"|"+c.pid;
  if(!/^\d+\|\d+$/.test(key)||seen.has(key)||!c.team)continue;
  seen.add(key);
  const matches=(dataset.TP||[]).filter(p=>String(p.id)===c.pid&&String(p.t?.eid)===c.event&&p.t?.ab===c.team);
  if(matches.length!==1)continue;
  const kickoff=Date.parse(matches[0].t.time);
  if(!(kickoff>now))continue;
  const role=[-1,0,1].includes(c.offenseSignal)?c.offenseSignal:null;
  const injury=["agreement_on_concern","conflict"].includes(c.injury)?c.injury:null;
  if(role===null&&injury===null)continue;
  players[key]={team:c.team,kickoff:matches[0].t.time,role,injury};
 }
 return {version:1,updated:at,players};
}
