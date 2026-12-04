// Saves Prop$macker account counts (no names or emails) to app-stats.json for JARVIS.
// Uses the site's public publishable key and the app_stats() database function, which returns counts only.
import fs from "node:fs";
const URL = "https://qjwymlndcxycylsgxxca.supabase.co/rest/v1/rpc/app_stats";
const KEY = "sb_publishable_2QbgAGBrrJflREYkf2SOVA_awD6mnFs";
const r = await fetch(URL, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: "{}" , signal: AbortSignal.timeout(15000) });
if (!r.ok) { console.error("app_stats failed: " + r.status + " " + (await r.text()).slice(0, 200)); process.exit(1); }
const s = await r.json();
const out = { updated: new Date().toISOString(), users: s.users, confirmed: s.confirmed, new24h: s.new24h, new7d: s.new7d, feedbackNew: s.feedbackNew, feedbackTotal: s.feedbackTotal };
fs.writeFileSync("app-stats.json", JSON.stringify(out, null, 1) + "\n");
console.log("Accounts: " + out.users + " (" + out.new24h + " new today) · feedback waiting: " + out.feedbackNew);
