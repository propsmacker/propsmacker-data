import {scheduledReserve} from "./unify-freshness.mjs";
// Read-only, aggregate comparison. Does not publish individual Pinnacle prices.
// Pinnacle only runs if every Hard Rock pull still scheduled this month stays covered, plus 5 spare
// calls for watchdog recoveries. Hard Rock always wins; Pinnacle simply skips when the month is tight.
export function benchmarkBudget(usage, cap, now = new Date()) {
  const reserve = scheduledReserve(new Date(now).getTime()) + 5;
  return Number.isFinite(usage) && Number.isFinite(cap) && usage + 1 + reserve <= cap;
}
function pairs(market, info) {
  const players = new Map();
  if (!market || market.marketActive === false || !info?.prop || info.period !== "result" || !Number.isFinite(info.line)) return players;
  for (const [oid, outcome] of Object.entries(market.outcomes || {})) {
    const side = info.outcomes?.[oid];
    if (!["Over","Under"].includes(side)) continue;
    for (const [id,p] of Object.entries(outcome.players || {})) {
      if (id === "0" || p.active === false || !p.playerName || !Number.isFinite(p.price) || p.price <= 1) continue;
      const pair = players.get(id) || {name:p.playerName};
      if (pair.name !== p.playerName) { pair.invalid=true; continue; }
      pair[side] = p.price; players.set(id,pair);
    }
  }
  for (const [id,p] of players) if (p.invalid || !p.Over || !p.Under) players.delete(id);
  return players;
}
const fairOver = p => (1/p.Over)/(1/p.Over+1/p.Under);
const active = b => b && b.bookmakerIsActive !== false && b.suspended !== true;
const future = (f,now) => f.statusId === 0 && Date.parse(f.startTime)>now;
export function compareBooks(hardRock, pinnacle, markets, book="hardrockbet", now=Date.now()) {
  const rows=matchProps(hardRock,pinnacle,markets,book,now);
  const matchedProps=rows.length,absGap=rows.reduce((s,r)=>s+Math.abs(r.hardRockFairOver-r.pinnacleFairOver),0);
  return {matchedFixtures:new Set(rows.map(r=>r.fixtureId)).size+rows.emptyFixtures,matchedProps,meanAbsoluteProbabilityGap:matchedProps?Math.round(absGap/matchedProps*10000)/10000:null};
}
// Every prop both books price on both sides: same fixture, market, line and player.
// Pinnacle's no-vig chance is kept next to Hard Rock's for later accuracy research.
export function matchProps(hardRock, pinnacle, markets, book="hardrockbet", now=Date.now()) {
  const byId = new Map(pinnacle.map(f=>[f.fixtureId,f]));
  const rows=[];let empty=0;
  for (const h of hardRock) {
    const p = byId.get(h.fixtureId),hb=h.bookmakerOdds?.[book],pb=p?.bookmakerOdds?.pinnacle;
    if (!p || !future(h,now) || !future(p,now) || !active(hb) || !active(pb) ||
        h.participant1Id!==p.participant1Id || h.participant2Id!==p.participant2Id ||
        h.tournamentId!==p.tournamentId || Date.parse(h.startTime)!==Date.parse(p.startTime)) continue;
    let found=0;
    for (const [mid,hm] of Object.entries(hb.markets||{})) {
      const info=markets[mid],a=pairs(hm,info),b=pairs(pb.markets?.[mid],info);
      for (const [id,x] of a) {
        const y=b.get(id); if(!y || x.name!==y.name) continue;
        found++;
        rows.push({fixtureId:h.fixtureId,start:h.startTime,type:info?.type??null,market:mid,line:info.line,name:x.name,
          hardRockFairOver:Math.round(fairOver(x)*1e4)/1e4,pinnacleFairOver:Math.round(fairOver(y)*1e4)/1e4});
      }
    }
    if(!found)empty++;
  }
  rows.emptyFixtures=empty;
  return rows;
}
