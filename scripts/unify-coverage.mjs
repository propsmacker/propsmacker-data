// Snapshot-to-source coverage, diagnostic only. Never claims that every player prop is available.
import {weatherClass} from "./evolution-weather.mjs";
const normalize=v=>typeof v==="string"?v.toLowerCase().replace(/[^a-z0-9]/g,""):"";
// A reversed book order identifies a coverage gap only. Never swap spreads
// or attribute an outcome to the other team to make a fixture pass.
export function fixturePair(teams,game){
 const start=Date.parse(game?.start),home=normalize(game?.home),away=normalize(game?.away);
 if(!Number.isFinite(start)||!home||!away||home===away)return {invalid:true};
 const eligible=teams.filter(t=>t?.eid&&t.live!==true&&Math.abs(Date.parse(t.time)-start)<=15*60000);
 const h=eligible.filter(t=>normalize(t.name)===home),a=eligible.filter(t=>normalize(t.name)===away);
 if(h.length!==1||a.length!==1||String(h[0].eid)!==String(a[0].eid))return {};
 const eid=String(h[0].eid);
 if(h[0].ha==="home"&&a[0].ha==="away")return {matched:eid};
 if(h[0].ha==="away"&&a[0].ha==="home")return {reversed:eid};
 return {};
}

export function integrationCoverage({candidates=[],lines,players={},sourceReads={},attempts={},at}){
 const now=Date.parse(at),leagues={};
 for(const lg of ["nba","nfl","nhl","mlb"]){
  const dataset=players[lg],ts=Array.isArray(dataset?.teams)?dataset.teams:[],day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
  const games=(Array.isArray(lines?.games)?lines.games:[]).filter(g=>String(g?.league).toLowerCase()===lg&&g.live!==true&&Date.parse(g.start)>now&&(lg==="nfl"||day.format(new Date(g.start))===day.format(new Date(now))));
  const expected=new Set(),reversedEvents=[];let unmatched=0;
  for(const g of games){
   const pair=fixturePair(ts,g);
   if(pair.matched)expected.add(pair.matched);
   else {unmatched++;if(pair.reversed)reversedEvents.push(pair.reversed);}
  }
  const rows=candidates.filter(c=>c.lg===lg&&c.eid&&Date.parse(c.time)>now);
  const captured=new Set(rows.map(c=>String(c.eid)).filter(e=>expected.has(e)));
  const priced=new Set(rows.filter(c=>c.features?.hasBook===true&&c.features?.bookLineMatches===true&&Number.isFinite(c.price)).map(c=>String(c.eid)));
  const missingWeather=new Set(),gradeConflicts=new Set();
  if(lg==="nfl")for(const c of rows){
   const cl=weatherClass(c.features?.weather,now,Date.parse(c.time)),risk=c.features?.weatherRisk;
   if(["not_captured","unknown","invalid"].includes(cl))missingWeather.add(String(c.eid));
   if((risk==="high"&&c.ai>64)||(["unknown","moderate"].includes(risk)&&c.ai>79))gradeConflicts.add(String(c.eid));
  }
  const missingCandidates=[...expected].filter(e=>!captured.has(e)),missingPrices=[...expected].filter(e=>!priced.has(e));
  leagues[lg]={attempt:attempts[lg]||"not_attempted",expectedFixtures:games.length,unmatchedFixtures:unmatched,reversedEvents,matchedEvents:expected.size,capturedEvents:captured.size,missingCandidateEvents:missingCandidates.length,missingPricedEvents:missingPrices.length,missingCandidates,missingPrices,weatherMissingEvents:missingWeather.size,weatherGradeConflictEvents:gradeConflicts.size,sourcePinned:!!sourceReads["player-data/"+lg+".json"],linesPinned:!!sourceReads["lines.json"]};
 }
 return {version:1,updated:at,leagues,scope:"Pregame current Eastern slate (NFL all upcoming feed fixtures); captured candidate events, not exhaustive player/market coverage."};
}
