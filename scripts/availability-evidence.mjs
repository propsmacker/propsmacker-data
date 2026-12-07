// Evidence-only pregame availability. Injury comments are review leads, not confirmed limits.
// A reviewed registry may contain explicit, source-linked event/player facts.
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const verifiedHosts=new Set(["www.nba.com","nba.com","www.nhl.com","nhl.com","www.nfl.com","nfl.com","www.mlb.com","mlb.com"]);
function exact(x,c){return String(x?.event)===String(c.eid)&&String(x?.player)===String(c.pid)&&x.league===c.lg&&x.team===c.team&&Date.parse(x.kickoff)===Date.parse(c.time)}
function validRecord(x,c,at){
 if(!exact(x,c))return false;
 const t=Date.parse(at),issued=Date.parse(x.issuedAt),reviewed=Date.parse(x.reviewedAt),start=Date.parse(c.time);
 if(!(issued<=reviewed&&reviewed<=t&&t<start&&t-issued<=24*36e5))return false;
 try{const u=new URL(x.url);return u.protocol==="https:"&&!u.username&&!u.password&&verifiedHosts.has(u.hostname)&&u.pathname.length>1&&typeof x.excerpt==="string"&&x.excerpt.trim().length>=12;}catch{return false}
}
export function availabilityEvidence(c,d,registry,at){
 const out={lineupStatus:"unverified",minutesRestriction:"unverified",restrictionLead:null};
 const t=Date.parse(at),start=Date.parse(c.time),source=Date.parse(d?.generatedAt),injAt=d?.INJ?.t;
 if(d?.league===c.lg&&source<=t&&t<start&&t-source<=12*36e5&&finite(injAt)&&injAt<=t&&t-injAt<=12*36e5){
  const p=(d.TP||[]).filter(p=>String(p.id)===String(c.pid)&&String(p.t?.eid)===String(c.eid)&&p.t?.ab===c.team&&Date.parse(p.t?.time)===start);
  const list=p.length===1?d.INJ.byTeam?.[p[0].t.name]:null;
  const entries=Array.isArray(list)?list.filter(x=>String(x.id)===String(c.pid)):[];
  const comment=entries.length===1?entries[0].comment:null;
  if(typeof comment==="string"&&/minutes?\s+(?:restriction|limit|cap)|restricted minutes|limited minutes|snap count|minutes?\s+management/i.test(comment)){
   out.restrictionLead={source:"ESPN injury comment",sourceAt:new Date(injAt).toISOString(),comment:comment.slice(0,500),status:"review_required"};
  }
 }
 const rows=registry?.version===1&&Array.isArray(registry.records)?registry.records.filter(x=>validRecord(x,c,at)):[];
 for(const type of ["lineup","minutes"]){
  const matches=rows.filter(x=>x.type===type);
  if(matches.length!==1)continue;
  const x=matches[0],evidence={url:x.url,issuedAt:x.issuedAt,reviewedAt:x.reviewedAt,excerpt:x.excerpt.slice(0,500)};
  if(type==="lineup"&&["starter","reserve","inactive"].includes(x.status)){out.lineupStatus="confirmed_"+x.status;out.lineupEvidence=evidence;}
  if(type==="minutes"&&x.status==="limit"&&c.lg==="nba"&&finite(x.maxMinutes)&&x.maxMinutes>0&&x.maxMinutes<48){out.minutesRestriction="confirmed_limit";out.maxMinutes=x.maxMinutes;out.minutesEvidence=evidence;}
  if(type==="minutes"&&x.status==="no_limit"&&c.lg==="nba"){out.minutesRestriction="confirmed_no_limit";out.minutesEvidence=evidence;}
 }
 return out;
}
