// Watchdog: are picks reaching people's phones? Reads counts only (no names or emails) from delivery_stats().
// Appends a problem to the integrity alert file (argv[2]) when someone got no lines, or when many people need the backup route.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
const URL_ = "https://qjwymlndcxycylsgxxca.supabase.co/rest/v1/rpc/delivery_stats";
const KEY = "sb_publishable_2QbgAGBrrJflREYkf2SOVA_awD6mnFs";
const people = n => n + (n === 1 ? " person" : " people");
export function assess(s) {
  const out = [], m = s.members;
  if (s.nolines > 0) out.push("Picks not reaching phones: " + s.nolines + "\n  " + people(s.nolines) + " of " + m + " who opened P$ in the last 24 hours got no Hard Rock lines, so their board was blank.");
  // One or two people on the backup is that person's connection. Three or more, and over a third of visitors, looks like GitHub itself.
  if (s.backup >= 3 && s.backup * 3 > m) out.push("Backup downloads high: " + s.backup + "\n  " + people(s.backup) + " of " + m + " needed the backup route in the last 24 hours. GitHub may be having trouble, and this uses Netlify credits.");
  return out;
}
async function main() {
  try {
    const r = await fetch(URL_, {method: "POST", headers: {apikey: KEY, "Content-Type": "application/json"}, body: "{}", signal: AbortSignal.timeout(15000)});
    if (!r.ok) throw new Error("delivery_stats " + r.status);
    const s = await r.json(), found = assess(s);
    console.log("Delivery, last 24h: " + JSON.stringify(s));
    if (found.length) fs.appendFileSync(process.argv[2], found.join("\n") + "\n");
  } catch (e) { console.log("::warning::Delivery check skipped: " + e.message); } // never breaks the rest of the watchdog
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
