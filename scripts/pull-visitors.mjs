// Pulls Prop$macker visitor stats from GoatCounter and saves visitors.json for the JARVIS command center.
// Needs the GOATCOUNTER_TOKEN secret (a GoatCounter API key with "Read statistics" permission).
// Only totals are saved (counts per day, page, referrer, device, browser, country); nothing about individual visitors.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SITE = process.env.GOATCOUNTER_SITE || "https://propsmacker.goatcounter.com";
const TZ = "America/New_York";

// Midnight in Eastern time, `daysAgo` days back, as an RFC3339 string GoatCounter accepts.
export function etMidnight(now, daysAgo = 0) {
  const d = new Date(now.getTime() - daysAgo * 86400000);
  const day = d.toLocaleDateString("en-CA", { timeZone: TZ });
  const off = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(d).find((p) => p.type === "timeZoneName").value; // e.g. "GMT-5"
  const m = off.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  const tz = m ? `${m[1]}${m[2].padStart(2, "0")}:${m[3] || "00"}` : "+00:00";
  return { day, iso: `${day}T00:00:00${tz}` };
}

// Next full hour in UTC (GoatCounter wants hour-rounded times).
export function nextHour(now) {
  const d = new Date(now.getTime());
  d.setUTCMinutes(0, 0, 0);
  d.setUTCHours(d.getUTCHours() + 1);
  return d.toISOString().replace(".000Z", "Z");
}

// Keeps only display-safe totals from a GoatCounter stats list.
export function topList(stats, n = 5) {
  return (stats || []).filter((s) => s && s.count > 0).slice(0, n)
    .map((s) => ({ name: (!s.name || s.name === "(unknown)" ? "Direct / unknown" : String(s.name)).slice(0, 80), count: s.count }));
}

// Page names only. Everything after "?" or "#" is dropped before saving (email links carry one-time codes there, and
// visitors.json is public), and the same page is added up into one row.
export function pageList(hits, n = 5) {
  const by = new Map();
  for (const h of hits || []) {
    if (!h || h.event) continue;
    const path = String(h.path || "/").split(/[?#]/)[0].slice(0, 120) || "/", row = by.get(path);
    if (row) row.count += h.count || 0;
    else by.set(path, { path, title: String(h.title || "").slice(0, 80), count: h.count || 0 });
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, n);
}

// Plain-English device groups from GoatCounter's screen-size buckets.
export function deviceSplit(sizes) {
  const out = { phone: 0, tablet: 0, computer: 0, unknown: 0 };
  for (const s of sizes || []) {
    // The API gives size groups as ids (phone, tablet, desktop, desktophd, unknown); older answers used names.
    const n = String(s.id || s.name || "").toLowerCase();
    const k = n.includes("phone") ? "phone" : n.includes("tablet") ? "tablet" : /desktop|monitor|computer/.test(n) ? "computer" : "unknown";
    out[k] += s.count || 0;
  }
  return out;
}

async function main() {
  const token = process.env.GOATCOUNTER_TOKEN;
  if (!token) throw new Error("GOATCOUNTER_TOKEN secret is missing");
  const now = new Date();
  const end = nextHour(now);
  const notFound = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (path, params) => {
    const url = new URL(SITE + "/api/v0/" + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" } });
    await sleep(300); // GoatCounter allows 4 requests a second
    // GoatCounter answers 404 when a time window has no visits yet; that means zero, not a failure.
    if (res.status === 404) { notFound.push(path); return {}; }
    if (!res.ok) throw new Error(`GoatCounter ${path} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  const today = etMidnight(now, 0), d7 = etMidnight(now, 6), d30 = etMidnight(now, 29);
  const r30 = { start: d30.iso, end };

  const todayT = await get("stats/total", { start: today.iso, end });
  const weekT = await get("stats/total", { start: d7.iso, end });
  const monthT = await get("stats/total", r30);
  const allT = await get("stats/total", { start: "2025-01-01T00:00:00Z", end });
  const pages = await get("stats/hits", { ...r30, limit: 50 });
  const refs = await get("stats/toprefs", { ...r30, limit: 5 });
  const sizes = await get("stats/sizes", r30);
  const browsers = await get("stats/browsers", { ...r30, limit: 4 });
  const places = await get("stats/locations", { ...r30, limit: 5 });

  const daily = (monthT.stats || []).map((s) => ({ day: s.day, visitors: s.daily || 0 }));
  const yesterdayDay = etMidnight(now, 1).day;
  const out = {
    updated: now.toISOString().replace(/\.\d+Z$/, "Z"),
    source: "GoatCounter",
    dashboard: SITE,
    visitors: {
      today: todayT.total || 0,
      yesterday: (daily.find((d) => d.day === yesterdayDay) || {}).visitors ?? null,
      last7: weekT.total || 0,
      last30: monthT.total || 0,
      allTime: allT.total || 0,
    },
    daily, // last 30 days, oldest first
    topPages: pageList(pages.hits),
    referrers: topList(refs.stats),
    devices: deviceSplit(sizes.stats),
    browsers: topList(browsers.stats, 4),
    countries: topList(places.stats),
  };
  if (notFound.length === 9) throw new Error("GoatCounter found no stats at all; check the site name and that the key has Read statistics");
  if (notFound.length) console.log("No visits yet for: " + notFound.join(", "));
  writeFileSync("visitors.json", JSON.stringify(out, null, 1) + "\n");
  console.log(`Visitors today ${out.visitors.today}, last 7 days ${out.visitors.last7}, last 30 days ${out.visitors.last30}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error("::error::" + e.message); process.exit(1); });
}
