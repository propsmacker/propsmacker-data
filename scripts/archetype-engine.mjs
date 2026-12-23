// Shared rules for the NFL and NHL archetypes. A sport hands over several looks at the season, each missing one recent stretch;
// a name or badge only counts when it shows up in LOOKS_NEEDED of them. No agreement means no name.
import {tierFor, signature, proof} from "./archetypes.mjs";
export const LOOKS = 6, LOOKS_NEEDED = 5;

export function steady(names, cousins = []) {
  const n = x => names.filter(y => y === x).length, sure = [...new Set(names.filter(Boolean))].find(x => n(x) >= LOOKS_NEEDED);
  if (sure) return sure;
  for (const c of cousins) if (names.filter(x => c.includes(x)).length >= LOOKS_NEEDED) return c.filter(n).sort((a, b) => n(b) - n(a) || (names[0] === b) - (names[0] === a))[0];
  return null;
}
// spec per position: ok(x) who counts, star(x) + stars = who may hold a Legend badge, rate = five [label, key, lowIsGood], name(x, p), badges = [[key, value, test]], backs = {name: [badge keys]}
export function look(pool, specs) {
  const out = {};
  for (const [pos, s] of Object.entries(specs)) {
    const rows = pool.filter(x => x.pos === pos && s.ok(x)), n = rows.length; if (n < 2) continue;
    const pct = (f, x) => rows.filter(y => f(y) < f(x)).length / (n - 1), best = new Set([...rows].sort((a, b) => s.star(b) - s.star(a)).slice(0, s.stars).map(x => x.id));
    for (const x of rows) out[x.id] = {k: pos, a: s.name(x, k => pct(y => y[k], x)), r: s.rate.map(([, k, low]) => Math.round(55 + 44 * pct(y => low ? -y[k] : y[k], x))), s: s.rate.map(q => q[4](x)), b: [], rk: {}};
    for (const [key, k, test] of s.badges) for (const x of rows) {
      const rank = 1 + rows.filter(y => y[k] > x[k]).length; out[x.id].rk[key] = [Math.round(x[k] * 100) / 100, rank, n]; let t = tierFor(rank, n); if (t === "legend" && !best.has(x.id)) t = "hof";
      if (t && test(x)) out[x.id].b.push([key, t, Math.round(x[k] * 100) / 100, rank]);
    }
    for (const x of rows) Object.defineProperty(out[x.id], "why", {value: name => proof(s.proof?.[name], x, rows, s.say || {}, s.digits)});
    for (const x of rows) { const o = out[x.id], own = s.backs[o.a] || []; o.b.sort((a, b) => own.includes(b[0]) - own.includes(a[0]) || a[3] - b[3]); }
  }
  return out;
}
export function build(looks, specs, cousins) {
  const out = {};
  for (const [id, cur] of Object.entries(looks[0])) {
    const seen = looks.map(l => l[id]), a = steady(seen.map(x => x?.a || null), cousins), own = specs[cur.k].backs[a] || [];
    const b = cur.b.filter(k => seen.filter(x => x?.b.some(y => y[0] === k[0])).length >= LOOKS_NEEDED).sort((x, y) => own.includes(y[0]) - own.includes(x[0]) || x[3] - y[3]);
    // The badge beside a name always matches it. A badge alone is not a name.
    const sig = signature(own, b, cur.rk); if (sig) b.unshift(sig);
    if (a && sig !== false) out[id] = {k: cur.k, a, r: cur.r, s: cur.s, b, p: cur.why(a)};
  }
  return out;
}
export const labels = specs => Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, s.rate.map(r => r[3])]));
