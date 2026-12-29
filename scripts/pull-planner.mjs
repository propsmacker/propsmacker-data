// Plans Hard Rock line pulls around each day's real game times and stays inside the monthly OddsPapi budget.
// Each check waits for the next pull and then starts the next check itself (pull-planner.yml); GitHub's own timer is only a backup. It makes no OddsPapi calls itself, and starts pull-lines.yml when a pull is due.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
const MIN = 6e4, HOUR = 36e5;
export const CAP = 240, SPARE = 5;      // free plan = 250; SPARE is kept for name lookups and repairs
const LEAD = 30, GROUP = 75, DEADLINE = 5; // minutes: pull this long before tip; games this close share a pull; too late after this
const FRESH = 10;                         // minutes: lines this new when a pull comes due don't need another
const WAIT = 120;                        // minutes: the longest one check waits before the next check takes over
const RETRY = 10;                        // minutes: look again this soon while a pull is running, in case it fails
const MAX = 9, MIN_DAY = 3;
const MAX_GAP = 8;                       // hours: the site hides lines older than 9, so no gap may be longer than this. Overnight is tighter (the morning pull can run late)
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

const parts = t => Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).formatToParts(new Date(t)).map(p => [p.type, p.value]));
// The betting day runs 4 a.m. to 4 a.m. Eastern, so a late West Coast game belongs to the night it's played.
export const etDay = t => { const p = parts(t - 4 * HOUR); return p.year + "-" + p.month + "-" + p.day; };
export function etTime(day, h, m = 0) { // Eastern clock time -> timestamp, right in both winter and summer time
  const guess = Date.parse(day + "T" + String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00Z");
  for (const off of [5, 4]) { const t = guess + off * HOUR, p = parts(t); if (+p.hour === h && +p.minute === m) return t; }
  return guess + 5 * HOUR;
}
export const daysLeft = now => { const d = new Date(now); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - Number(etDay(now).slice(8)) + 1; };

// How many pulls today may use: an even share of what's left this month. Calls a quiet day doesn't need roll on to later days.
export function dayBudget(usage, now, cap = CAP) {
  const month = new Date(now).toISOString().slice(0, 7), same = usage?.month === month, calls = same ? usage.calls : 0;
  const start = same && usage.day === etDay(now) ? usage.dayStart : calls;
  // On the last evening of a month the new month's budget has already begun (it resets at midnight UTC).
  const left = Math.max(1, etDay(now).slice(0, 7) === month ? daysLeft(now) : 31);
  const share = Math.floor((cap - SPARE - start) / left);
  return {total: Math.max(0, Math.min(cap - SPARE - start, MAX, Math.max(MIN_DAY, share))), used: calls - start, calls};
}

// starts: [[ISO time, league], ...] for the day. Returns pull times, earliest first.
export function planDay(day, starts, budget) {
  const morning = {at: etTime(day, 5), why: "Morning picks", games: 0, keep: true};
  const list = starts.map(([t, lg]) => [Date.parse(t), lg]).filter(x => Number.isFinite(x[0])).sort((a, b) => a[0] - b[0]);
  const groups = [];
  for (const [t, lg] of list) { const g = groups.at(-1); if (g && t - g.first <= GROUP * MIN) { g.n++; g.lg.add(lg); g.w += lg === "NHL" ? .5 : 1; } else groups.push({first: t, n: 1, w: lg === "NHL" ? .5 : 1, lg: new Set([lg])}); }
  let pulls = groups.map(g => ({at: Math.max(g.first - LEAD * MIN, morning.at + 30 * MIN, g.first >= etTime(day, 22) ? etTime(day, 21, 15) : 0), first: g.first, games: g.n, w: g.w, why: "Before " + g.n + (g.n === 1 ? " game" : " games") + " (" + [...g.lg].join(", ") + ")"}));
  const nextMorning = morning.at + 24 * HOUR;
  // Any gap over 8 hours gets a pull of its own, or the board would go blank.
  const withFresh = list => {
    const out = [morning, ...list];
    for (let k = 0; k < out.length; k++) {
      const next = out[k + 1]?.at ?? nextMorning, prev = out[k].at; if (next - prev <= (next === nextMorning ? 7.8 : MAX_GAP) * HOUR) continue;
      const at = next === nextMorning ? Math.min(prev + MAX_GAP * HOUR, etTime(day, 21, 15)) : Math.min(Math.max(prev + (next - prev) / 2, etTime(day, 11)), prev + MAX_GAP * HOUR);
      out.splice(k + 1, 0, {at, why: "Keeps lines fresh", games: 0});
    }
    return out;
  };
  // More start times than pulls: drop the one that costs least (few games, and another pull not long before it).
  // Its games still show, on the lines from the pull before.
  let out = withFresh(pulls);
  while (out.length > budget && pulls.length) {
    const ranked = pulls.map(p => ({p, c: p.w * (p.at - out[out.indexOf(p) - 1].at)})).sort((a, b) => a.c - b.c);
    const drop = ranked.find(r => withFresh(pulls.filter(x => x !== r.p)).length < out.length) || ranked[0];
    pulls = pulls.filter(x => x !== drop.p); out = withFresh(pulls);
  }
  // Pulls to spare: split the longest gaps of 3+ hours, so afternoon injury news and line moves are caught too.
  // Never before 11 a.m. (little changes), and at least 90 minutes from other pulls. Calls that aren't useful roll on to later days.
  while (pulls.length && out.length < budget) {
    const spots = out.slice(1).map((p, k) => { const prev = out[k].at, gap = p.at - prev; return {k: k + 1, gap, at: Math.max(prev + gap * .55, etTime(day, 11)), prev, next: p.at}; })
      .filter(x => x.gap >= 3 * HOUR && x.at - x.prev >= 90 * MIN && x.next - x.at >= 90 * MIN).sort((a, b) => b.gap - a.gap);
    if (!spots.length) break;
    out.splice(spots[0].k, 0, {at: Math.round(spots[0].at / (15 * MIN)) * 15 * MIN, why: "Injury and line check", games: 0});
  }
  // The pull before the biggest evening group also takes the once-a-day Pinnacle reading, if the budget allows (pull-lines.mjs decides).
  const eve = out.filter(p => p.first >= etTime(day, 17)).sort((a, b) => b.w - a.w)[0]; if (eve) eve.pinnacle = true;
  return out;
}
// Today's start times from three places: ESPN's schedule (knows games before Hard Rock posts them), the current lines, and
// the times saved earlier today (games leave both feeds once they start).
export function startsFor(day, feed, saved, espn = {}) {
  const m = new Map((saved?.day === day ? saved.starts : []).map(s => [s[1] + "|" + s[2], s]));
  const add = (t, lg, home) => { if (home && Number.isFinite(Date.parse(t)) && etDay(Date.parse(t)) === day) m.set(lg + "|" + home, [new Date(t).toISOString(), lg, home]); };
  for (const [lg, d] of Object.entries(espn)) for (const t of d?.teams || []) if (t.ha === "home") add(t.time, lg, t.name);
  for (const g of feed?.games || []) add(g.start, g.league, g.home);
  return [...m.values()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
}
export const readEspn = () => Object.fromEntries(["NBA", "NFL", "NHL", "MLB"].map(lg => [lg, read("player-data/" + lg.toLowerCase() + ".json", null)]));
export function decide(now, feed, usage, saved, runs = [], espn = {}) {
  const day = etDay(now), starts = startsFor(day, feed, saved, espn), b = dayBudget(usage, now), plan = planDay(day, starts, b.total), last = Date.parse(feed?.updated) || 0;
  // The morning pull has its own clock (pull-lines.yml). The planner only steps in if that one hasn't landed by 5:40.
  const passed = plan.filter(p => p.at + (p.keep ? 40 * MIN : 0) <= now), due = passed.at(-1);
  const res = {day, plan, budget: b, due: null, reason: "Nothing due"};
  if (!due) return res;
  if (last >= due.at - (due === plan.at(-1) ? 5 : FRESH) * MIN) return {...res, reason: "Already fresh"};       // a pull just before counts (the night's last one must be late enough to reach morning)
  if (due.first && due !== plan.at(-1) && now > due.first - DEADLINE * MIN) return {...res, reason: "Too late for that game group"}; // the night's last pull always runs: it carries the board to morning
  if (b.calls >= CAP - 2 || b.used >= Math.max(b.total, plan.length) + 2) return {...res, reason: "Budget used"};
  if (runs.some(r => r.status !== "completed")) return {...res, reason: "A pull is already running"};
  if (runs.filter(r => Date.parse(r.createdAt) >= due.at - 20 * MIN).length >= 2) return {...res, reason: "Tried twice already"}; // never burns calls on a broken feed
  return {...res, due, reason: due.why};
}
// Milliseconds this check should wait before looking again: until the next planned pull, or WAIT if that's further off. Never 0,
// so checks can hand over to each other all day and night without spinning. The morning pull has its own clock, so for that one it
// looks at 5:41, just after decide() starts treating it as missed.
export function waitFor(now, plan, reason = "") {
  const morning = plan[0].at + 41 * MIN, next = Math.min(...[...plan.filter(p => !p.keep).map(p => p.at), morning, morning + 24 * HOUR].filter(t => t > now));
  return Math.min(next - now, (reason === "A pull is already running" ? RETRY : WAIT) * MIN);
}
const clock = t => new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", hour: "numeric", minute: "2-digit"}).format(new Date(t));
export const show = plan => plan.map(p => clock(p.at) + "  " + p.why + (p.pinnacle ? " + Pinnacle" : "")).join("\n");
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const r = decide(Date.now(), read("lines.json", null), read("usage.json", null), read("pull-plan.json", null), JSON.parse(process.env.RUNS || "[]"), readEspn());
  console.log("Plan for " + r.day + " (" + r.budget.used + " of " + r.budget.total + " pulls used, " + r.budget.calls + "/" + CAP + " this month)\n" + show(r.plan) + "\n=> " + (r.due ? "PULL NOW: " : "") + r.reason);
  const wait = r.due ? 0 : Math.ceil(waitFor(Date.now(), r.plan, r.reason) / 1000);
  if (wait) console.log("Looking again in " + Math.round(wait / 60) + " min.");
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "pull=" + !!r.due + "\npinnacle=" + !!r.due?.pinnacle + "\nwait=" + wait + "\n");
}
