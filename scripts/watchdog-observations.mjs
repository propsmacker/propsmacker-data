// A candidate log is an archive. Only rows at this capture time can describe
// the latest observation, and even a full capture cannot prove live visibility.
export function latestObservations(rows, now, capturedAt, maxHours=8) {
  const upcoming=rows.filter(p=>Date.parse(p?.time)>now);
  const stamp=p=>Date.parse((p.last??p.first)?.at);
  const observedAt=upcoming.reduce((latest,p)=>{
    const t=stamp(p);
    return t<=now&&t>latest?t:latest;
  },-Infinity);
  const at=capturedAt==null?observedAt:Date.parse(capturedAt);
  const unique=new Map();
  if(at<=now&&now-at<=maxHours*36e5) for(const p of upcoming) {
    if(stamp(p)!==at||!p.lg||!p.eid||!p.pid||!p.k||!p.dir)continue;
    const key=[p.lg,p.eid,p.pid,p.k,p.dir].join("|");
    if(!unique.has(key))unique.set(key,p);
    else {
      const prior=unique.get(key);
      if(prior&&JSON.stringify(prior.last??prior.first)!==JSON.stringify(p.last??p.first))unique.set(key,null);
    }
  }
  const candidates=[...unique.values()].filter(Boolean);
  return {candidates,observedAt,ambiguous:unique.size-candidates.length};
}

// Keep the original pick intact. Do not substitute a first price, trend, guard
// or injury status when an older writer omitted those fields on a later pass.
export function atObservation(p) {
  const o=p.last??p.first;
  if(!o)return p;
  const initial=!p.last||p.first?.at===o.at;
  const evidence=o.ratingEvidence;
  const features={
    ...(initial?p.features:{}), ...evidence,
    researchOnly:o.researchOnly??(initial&&p.features?.researchOnly===true),
    teammateGuard:o.teammateGuard??(initial?p.features?.teammateGuard:null),
    weatherRisk:o.weatherRisk??(initial?p.features?.weatherRisk:null)
  };
  return {...p,features,first:o,top:o.top===true,ai:o.ai,line:o.line,price:o.price,
    rating:o.rating??(initial?p.rating:null),ratingPolicy:evidence?evidence.ratingPolicy:p.ratingPolicy,
    fair:evidence?evidence.fair:initial?p.fair:null,simHits:evidence?evidence.simHits:initial?p.simHits:null};
}
