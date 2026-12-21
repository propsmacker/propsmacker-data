// Pinnacle pregame ledger (research only, never shown on the site or used for picks yet).
// Once a day, close to tip-off, the lines job saves Pinnacle's no-vig chance for every prop that
// Hard Rock also prices, next to Hard Rock's own no-vig chance. After 2-3 weeks the grader's results
// can show whether leaning on Pinnacle would have made P$'s picks more accurate.
// This repo is public, so the ledger is encrypted (AES-256-GCM) with the existing NFL_SHADOW_KEY secret:
// individual Pinnacle prices are never published.
import fs from "node:fs";
import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";

export const LEDGER="brain/pinnacle-pregame.enc.json";
const KEEP_DAYS=45;

export function ledgerKey(env=process.env){
  const s=(env.PINNACLE_LEDGER_KEY||env.NFL_SHADOW_KEY||"").trim();
  return /^[0-9a-fA-F]{64}$/.test(s)?Buffer.from(s,"hex"):null;
}
export function seal(value,key){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  const body=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return {version:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),body:body.toString("base64")};
}
export function unseal(record,key){
  if(record?.version!==1)throw Error("Unknown encrypted ledger version");
  const d=createDecipheriv("aes-256-gcm",key,Buffer.from(record.iv,"base64"));d.setAuthTag(Buffer.from(record.tag,"base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(record.body,"base64")),d.final()]).toString("utf8"));
}
// Merge one pull into the ledger. A later pull for the same prop replaces the earlier one, so each
// prop keeps the price closest to its start. Props for games already started are never overwritten.
// Rows without a Hard Rock price (Pinnacle-only lines, Dec 21, 2026) never replace a matched row from the same pull.
// games: Pinnacle's main full-game lines per fixture, same keep/replace rules as props.
export function mergeRows(ledger,rows,at,now=Date.parse(at),games=[]){
  const out={version:1,rows:{...(ledger?.rows||{})},games:{...(ledger?.games||{})}};
  const fresh=new Set();
  for(const r of rows){
    if(!(Date.parse(r.start)>now))continue;
    const key=[r.fixtureId,r.type??r.market,r.line,r.name].join("|");
    if(r.hardRockFairOver==null&&fresh.has(key))continue;
    fresh.add(key);
    out.rows[key]={start:r.start,type:r.type,line:r.line,name:r.name,pinnacle:r.pinnacleFairOver,...(r.hardRockFairOver!=null?{hardRock:r.hardRockFairOver}:{}),at,minutesBefore:Math.round((Date.parse(r.start)-now)/6e4)};
  }
  for(const g of games||[]){
    if(!(Date.parse(g.start)>now))continue;
    out.games[g.fixtureId]={start:g.start,p1:g.p1,p2:g.p2,tournamentId:g.tournamentId,lines:g.lines,at};
  }
  const cut=now-KEEP_DAYS*864e5;
  for(const [k,r] of Object.entries(out.rows))if(!(Date.parse(r.start)>=cut))delete out.rows[k];
  for(const [k,g] of Object.entries(out.games))if(!(Date.parse(g.start)>=cut))delete out.games[k];
  out.updated=at;
  return out;
}
// Returns a short summary for the log, or null if the ledger could not be saved.
export function saveRows(rows,at,{file=LEDGER,key=ledgerKey(),games=[]}={}){
  if(!key){console.log("Pinnacle ledger not saved: NFL_SHADOW_KEY secret unavailable.");return null;}
  let ledger=null;
  if(fs.existsSync(file)){try{ledger=unseal(JSON.parse(fs.readFileSync(file,"utf8")),key)}catch(e){console.log("Pinnacle ledger unreadable, keeping it untouched:",e.message);return null;}}
  const next=mergeRows(ledger,rows,at,Date.parse(at),games);
  fs.writeFileSync(file,JSON.stringify(seal(next,key))+"\n");
  return {saved:rows.length,total:Object.keys(next.rows).length,games:Object.keys(next.games).length};
}
