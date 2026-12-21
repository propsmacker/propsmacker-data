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
// Every Pinnacle player prop priced on both sides, whether or not Hard Rock posts the same line (Dec 21, 2026).
// Research converts Pinnacle's chance to Hard Rock's line when the books differ by a point or so.
export function pinnacleProps(pinnacle, markets, now=Date.now()) {
  const rows=[];
  for (const p of pinnacle||[]) {
    const pb=p?.bookmakerOdds?.pinnacle;
    if (!future(p,now) || !active(pb)) continue;
    for (const [mid,pm] of Object.entries(pb.markets||{})) {
      const info=markets[mid];
      for (const [,y] of pairs(pm,info))
        rows.push({fixtureId:p.fixtureId,start:p.startTime,type:info?.type??null,market:mid,line:info.line,name:y.name,pinnacleFairOver:Math.round(fairOver(y)*1e4)/1e4});
    }
  }
  return rows;
}
// Pinnacle's main full-game lines (spread, game total, team totals, moneyline) as two-way no-vig chances (Dec 21, 2026).
// Main line = the one priced closest to even. Research only: blowout risk and game-line picks.
const GAME_LINE=/^(Handicap|Over Under|Over Under Team [12]|Winner|Moneyline) \(incl\. overtime\)$/;
export function pinnacleGameLines(pinnacle, markets, now=Date.now()) {
  const out=[];
  for (const p of pinnacle||[]) {
    const pb=p?.bookmakerOdds?.pinnacle;
    if (!future(p,now) || !active(pb)) continue;
    const best={};
    for (const [mid,m] of Object.entries(pb.markets||{})) {
      const info=markets[mid];
      if (!info || info.prop || m.marketActive===false || info.period!=="result" || !GAME_LINE.test(info.name||"")) continue;
      const prices=[];
      for (const [oid,o] of Object.entries(m.outcomes||{}))
        for (const pl of Object.values(o.players||{}))
          if (pl.active!==false && Number.isFinite(pl.price) && pl.price>1) prices.push([String(info.outcomes?.[oid]??oid),pl.price]);
      if (prices.length!==2) continue;
      const a=1/prices[0][1],b=1/prices[1][1],fair=a/(a+b),row=[info.name,Number.isFinite(info.line)?info.line:null,prices[0][0],Math.round(fair*1e4)/1e4,prices[1][0]];
      const cur=best[info.name];
      if (!cur || Math.abs(fair-.5)<Math.abs(cur[3]-.5)) best[info.name]=row;
    }
    const lines=Object.values(best);
    if (lines.length) out.push({fixtureId:p.fixtureId,start:p.startTime,p1:p.participant1Id,p2:p.participant2Id,tournamentId:p.tournamentId,lines});
  }
  return out;
}
