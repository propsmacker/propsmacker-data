// Project 65: descriptive, prospective usage evidence. No scoring or provider calls.
const nonneg=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
const round=x=>Math.round(x*1e6)/1e6;
const sum=a=>a.reduce((s,x)=>s+x,0);
const definitions={
 nba:{points:["offensive_opportunities_per_minute",n=>[n.fieldGoalsAttempted,n.freeThrowsAttempted,n.turnovers].every(nonneg)?n.fieldGoalsAttempted+.44*n.freeThrowsAttempted+n.turnovers:null,n=>n.minutes],threes:["three_point_attempts_per_minute",n=>n.threePointFieldGoalsAttempted,n=>n.minutes]},
 nfl:{passingYards:["pass_attempts_per_game",n=>n.passingAttempts],passingAttempts:["pass_attempts_per_game",n=>n.passingAttempts],completions:["pass_attempts_per_game",n=>n.passingAttempts],passingTouchdowns:["pass_attempts_per_game",n=>n.passingAttempts],interceptions:["pass_attempts_per_game",n=>n.passingAttempts],rushingYards:["carries_per_game",n=>n.rushingAttempts],rushingAttempts:["carries_per_game",n=>n.rushingAttempts],rushingTouchdowns:["carries_per_game",n=>n.rushingAttempts],receivingYards:["targets_per_game",n=>n.receivingTargets],receptions:["targets_per_game",n=>n.receivingTargets],receivingTouchdowns:["targets_per_game",n=>n.receivingTargets]}
};
export function captureUsage(c,d,at){
 const def=definitions[c?.lg]?.[c?.k];
 const base={version:1,mode:"shadow_only",capturedAt:at,metric:def?.[0]??null};
 const fail=reason=>({...base,status:reason});
 if(!def)return fail("unsupported_market");
 const t=Date.parse(at),src=Date.parse(d?.generatedAt),start=Date.parse(c.time);
 if(!Number.isFinite(t)||!Number.isFinite(start)||!(t<start))return fail("not_pregame");
 if(d?.league!==c.lg||!Number.isFinite(src)||src>t||t-src>6*36e5)return fail("missing_stale_or_future_source");
 const matches=(d.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start&&p.t?.live===false);
 if(matches.length!==1)return fail("unverified_fixture");
 const games=(matches[0].g||[]).filter(g=>Number.isFinite(Date.parse(g.d))&&Date.parse(g.d)<=src-12*36e5).sort((a,b)=>Date.parse(b.d)-Date.parse(a.d)).slice(0,10);
 if(games.length<10||new Set(games.map(g=>Date.parse(g.d))).size!==games.length)return fail("insufficient_or_duplicate_history");
 const rows=games.map(g=>({num:def[1](g.n||{}),den:def[2]?def[2](g.n||{}):1}));
 if(rows.some(r=>!nonneg(r.num)||!nonneg(r.den)||r.den<=0||(c.lg==="nba"&&r.den>70)))return fail("invalid_or_missing_inputs");
 const ratio=rs=>sum(rs.map(r=>r.num))/sum(rs.map(r=>r.den));
 const last5=ratio(rows.slice(0,5)),prior5=ratio(rows.slice(5)),last10=ratio(rows);
 return {...base,status:"captured",source:"ESPN",sourceAt:d.generatedAt,sample:10,last5:round(last5),prior5:round(prior5),last10:round(last10),relativeChange:prior5>0?round(last5/prior5-1):null,shareStatus:"not_verified",unit:c.lg==="nba"?"opportunities_per_minute":"opportunities_per_game"};
}
