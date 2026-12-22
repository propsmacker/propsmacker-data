"""NFL model "nfl-seasons-v1" running quietly beside the live NFL rule. Shadow only: never shown on the site, never changes a pick.

The live rule reads a player's last 10 games (about 10 weeks in football). This model learns from every
NFL player since 2023 (nflverse public stats) using targets, carries, target share, defense faced, and the Vegas
spread and total. Before kickoff it freezes its side, the live rule's side, and the Hard Rock price for each prop, so both
are graded on the same props at the same prices. It trains only on weeks before the game's week.

Usage: python scripts/nfl-model-shadow.py [--root .] [--cache DIR]
"""
import argparse, json, math, os, re, sys, tempfile, urllib.request
from datetime import datetime, timezone

POLICY, START = "nfl-seasons-v1", "2026-12-22"
SEASONS = (2023, 2024, 2025, 2026)
URL = "https://github.com/nflverse/nflverse-data/releases/download/"
TRUST, EDGE, LONGSHOT = .35, .02, 130
TEAM = {"LAR": "LA", "WSH": "WAS", "JAC": "JAX"}
STATS = {  # P$ market: (stat, workload, positions, minimum recent workload)
    "receivingYards": ("receiving_yards", "targets", ("WR", "TE", "RB"), 2),
    "receptions": ("receptions", "targets", ("WR", "TE", "RB"), 2),
    "rushingYards": ("rushing_yards", "carries", ("RB", "QB"), 4),
    "rushingAttempts": ("carries", "carries", ("RB", "QB"), 4),
    "passingYards": ("passing_yards", "attempts", ("QB",), 15),
    "completions": ("completions", "attempts", ("QB",), 15),
    "rry": ("rry", None, ("RB", "WR", "TE"), 4),
}
NUM = ["attempts", "completions", "passing_yards", "passing_air_yards", "carries", "rushing_yards", "targets",
       "receptions", "receiving_yards", "receiving_air_yards", "target_share", "air_yards_share", "rry"]

team = lambda t: TEAM.get(t, t)
name = lambda s: re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", str(s).lower()))
num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)
dec = lambda o: 1 + (100 / -o if o < 0 else o / 100)
when = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))


def choose(z, over, under, weather="none"):
    """The model's side for one prop, or None. z = its chance of the over; prices are American odds."""
    if weather == "high":
        return None
    io, iu = 1 / dec(over), 1 / dec(under)
    fair = io / (io + iu)
    d = TRUST * (z - fair)
    for side, gain, odds, f in (("over", d, over, fair), ("under", -d, under, 1 - fair)):
        if gain >= EDGE and f + gain > 1 / dec(odds) and odds <= LONGSHOT:
            return side
    return None


def candidates(log, now):
    """Upcoming NFL props from the pick log, one per player and stat, with the live rule's side if it has one."""
    out = {}
    for p in log.values():
        if p.get("lg") != "nfl" or p.get("k") not in STATS or when(p["time"]) <= now:
            continue
        feats = p.get("features") or {}
        if not (num(p.get("line")) and num(p.get("overOdds", feats.get("overOdds"))) and num(p.get("underOdds", feats.get("underOdds")))):
            continue
        key = "|".join(("nfl", str(p["eid"]), str(p["pid"]), p["k"]))
        c = out.setdefault(key, dict(time=p["time"], n=p["n"], team=p["team"], opp=p["opp"], k=p["k"], line=p["line"],
                                     over=p.get("overOdds", feats.get("overOdds")), under=p.get("underOdds", feats.get("underOdds")),
                                     weather=feats.get("weatherRisk") or "none", live=None, liveRating=None))
        if p.get("rating") in ("Strong", "Good") and not feats.get("researchOnly") and p.get("dir") in ("over", "under") and p["line"] == c["line"]:
            c["live"], c["liveRating"] = p["dir"], p["rating"]
    return out


def actuals(results):
    """Verified final stat values by prop (either side's grade gives the same number)."""
    out = {}
    for k, r in results.items():
        a = k.split("|")
        if a[0] != "nfl":
            continue
        key = "|".join(a[:4])
        if r.get("r") == "V":
            out.setdefault(key, None)
        elif num(r.get("v")) and (r.get("verification") or {}).get("final") is True:
            out[key] = r["v"]
    return out


def tally(rows, field, keep=lambda r: True):
    w = l = p = 0
    u = 0.
    for r in rows:
        side = r.get(field)
        if not side or not keep(r) or not num(r.get("actual")):
            continue
        if r["actual"] == r["line"]:
            p += 1
            continue
        if (r["actual"] > r["line"]) == (side == "over"):
            w += 1
            u += dec(r[side]) - 1
        else:
            l += 1
            u -= 1
    n = w + l
    return dict(won=w, lost=l, push=p, hitRate=round(100 * w / n, 1) if n else None, units=round(u, 2))


def summary(props):
    rows = list(props.values())
    one = lambda rs: dict(newModel=tally(rs, "side"), newOvers=tally(rs, "side", lambda r: r["side"] == "over"),
                          newUnders=tally(rs, "side", lambda r: r["side"] == "under"),
                          liveRule=tally(rs, "live"), liveStrong=tally(rs, "live", lambda r: r["liveRating"] == "Strong"),
                          both=tally(rs, "side", lambda r: r["side"] == r["live"]),
                          captured=len(rs), graded=sum(num(r.get("actual")) for r in rs))
    out = one(rows)
    out["byWeek"] = {w: one([r for r in rows if r["week"] == w]) for w in sorted({r["week"] for r in rows})}
    out["byMarket"] = {k: tally([r for r in rows if r["k"] == k], "side") for k in STATS}
    return out


def fetch(cache):
    os.makedirs(cache, exist_ok=True)
    files = {f"s{y}.csv": URL + f"stats_player/stats_player_week_{y}.csv" for y in SEASONS}
    files["games.csv"] = URL + "schedules/games.csv"
    for f, u in files.items():
        p = os.path.join(cache, f)
        if not os.path.exists(p):
            urllib.request.urlretrieve(u, p)


def predict(cands, cache):
    """Adds week, projection (m) and chance of the over (z) to every prop the model can read."""
    import numpy as np
    import pandas as pd
    from sklearn.ensemble import HistGradientBoostingRegressor
    fetch(cache)
    D = pd.concat([pd.read_csv(os.path.join(cache, f"s{y}.csv"), low_memory=False) for y in SEASONS])
    D = D[D.position.isin(["QB", "RB", "WR", "TE", "FB"])].copy()
    D["rry"] = D.rushing_yards.fillna(0) + D.receiving_yards.fillna(0)
    D[NUM] = D[NUM].fillna(0)
    g = pd.read_csv(os.path.join(cache, "games.csv"), low_memory=False)
    g = g[g.season >= SEASONS[0]]
    # spread_line is the home team's expected winning margin.
    side = lambda a, b, h: g.assign(team=g[a], opponent_team=g[b], home=h, sp=g.spread_line * (1 if h else -1))[
        ["season", "week", "gameday", "team", "opponent_team", "home", "sp", "total_line"]]
    L = pd.concat([side("home_team", "away_team", 1), side("away_team", "home_team", 0)])
    keys = ["player_id", "player_display_name", "position", "season", "week", "team", "opponent_team"]
    D = D[keys + [c for c in NUM]]
    last = D.sort_values(["season", "week"]).groupby("player_id").tail(1)
    last = last.assign(nm=last.player_display_name.map(name))
    done = int(D[D.season == SEASONS[-1]].week.max())
    stubs, link = [], {}
    for key, c in cands.items():
        t, o = team(c["team"]), team(c["opp"])
        day = pd.Timestamp(when(c["time"]).date())
        m = L[(L.season == SEASONS[-1]) & (L.team == t) & (L.opponent_team == o)]
        m = m[(pd.to_datetime(m.gameday) - day).abs().dt.days <= 1]
        if len(m) != 1:
            continue
        wk = int(m.iloc[0].week)
        if done < wk - 1:  # last week's stats are not posted yet: try again on the next run
            continue
        q = last[(last.nm == name(c["n"])) & (last.season == SEASONS[-1])]
        q = q[q.team == t] if len(q) > 1 else q
        if len(q) != 1:
            continue
        q = q.iloc[0]
        link[key] = (q.player_id, wk)
        stubs.append(dict(player_id=q.player_id, player_display_name=q.player_display_name, position=q.position,
                          season=SEASONS[-1], week=wk, team=t, opponent_team=o))
    if not link:
        return {}
    weeks = sorted({w for _, w in link.values()})
    # Nothing from the game's own week may be used.
    D = D[~((D.season == SEASONS[-1]) & (D.week >= weeks[0]))]
    S = pd.DataFrame(stubs).drop_duplicates(["player_id", "week"]).assign(stub=1, **{c: np.nan for c in NUM})
    D = pd.concat([D.assign(stub=0), S], ignore_index=True)
    D = D.merge(L.drop(columns=["gameday", "opponent_team"]), on=["season", "week", "team"], how="left")
    D["tt"], D["t"] = D.total_line / 2 + D.sp / 2, D.season * 100 + D.week
    D = D.sort_values(["player_id", "t"]).reset_index(drop=True)
    gp, F = D.groupby("player_id"), []
    for c in NUM:
        s = gp[c].shift(1)
        for n in (3, 8, 16):
            D[f"{c}_{n}"] = s.groupby(D.player_id).transform(lambda x: x.rolling(n, min_periods=3).mean())
            F.append(f"{c}_{n}")
    D["ng"] = gp.cumcount()
    D["pc"] = D.position.map({"QB": 0, "RB": 1, "FB": 1, "WR": 2, "TE": 3})
    past = lambda a, by, c, n, k: a.groupby(by)[c].transform(lambda x: x.shift(1).rolling(n, min_periods=k).mean())
    tm = D.groupby(["t", "team"])[["attempts", "carries"]].sum().reset_index().sort_values("t")
    for c in ("attempts", "carries"):
        tm["tm_" + c] = past(tm, "team", c, 6, 2)
    D = D.merge(tm[["t", "team", "tm_attempts", "tm_carries"]], on=["t", "team"], how="left")
    model = lambda X, y: HistGradientBoostingRegressor(max_iter=220, learning_rate=.035, max_leaf_nodes=9, min_samples_leaf=60,
                                                       l2_regularization=5, loss="poisson", random_state=0).fit(X, np.maximum(y, 0))
    out = {}
    for k in sorted({cands[x]["k"] for x in link}):
        c, load, pos, low = STATS[k]
        a = D[D.position.isin(pos)].groupby(["t", "opponent_team", "position"])[c].sum().reset_index().sort_values("t")
        a["al"] = past(a, ["opponent_team", "position"], c, 8, 3)
        b = D.merge(a[["t", "opponent_team", "position", "al"]], on=["t", "opponent_team", "position"], how="left")
        b = b[b.position.isin(pos) & (b.ng >= 3)]
        b = b[(b[load + "_8"] >= low) if load else (b.targets_8 + b.carries_8 >= low)]
        X = F + ["home", "sp", "total_line", "tt", "ng", "tm_attempts", "tm_carries", "al", "pc"]
        tr, te = b[b.stub == 0], b[b.stub == 1]
        if not len(te):
            continue
        proj = dict(zip(zip(te.player_id, te.week), model(tr[X], tr[c]).predict(te[X])))
        # How far real games land from projections, measured on seasons the spread model never saw.
        old = tr.t < 202500
        q = np.maximum(model(tr[X][old], tr[c][old]).predict(tr[X][~old]), .2)
        ratio = tr[c][~old].values / q
        for key, who in link.items():
            if cands[key]["k"] != k or who not in proj:
                continue
            m = float(proj[who])
            w = np.exp(-(np.log(q / m) / .25) ** 2)
            line = cands[key]["line"]
            v = ratio * m
            decided = (w * (v != line)).sum()
            if decided > 0:
                out[key] = dict(week=who[1], m=round(m, 2), z=round(float((w * (v > line)).sum() / decided), 4))
    return out


def run(root, cache=None, now=None, predictor=predict):
    now = now or datetime.now(timezone.utc)
    path = os.path.join(root, "brain/nfl-model-shadow.json")
    load = lambda p, k: (json.load(open(p, encoding="utf-8")).get(k) or {}) if os.path.exists(p) else {}
    props = load(path, "props")
    before = json.dumps(props, sort_keys=True)
    log, res = {}, {}
    for kind, k, box in (("picks-log", "picks", log), ("picks-results", "results", res)):
        d = os.path.join(root, kind)
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if re.fullmatch(r"\d{4}-\d\d-\d\d\.json", f) and f[:10] >= START:
                box.update(load(os.path.join(d, f), k))
    fresh = {k: c for k, c in candidates(log, now).items() if k not in props}
    got = predictor(fresh, cache or tempfile.mkdtemp()) if fresh else {}
    if datetime.now(timezone.utc) > now:
        now = max(now, datetime.now(timezone.utc)) if predictor is predict else now
    for key, g in got.items():
        c = fresh[key]
        if when(c["time"]) <= now:  # kicked off while the model was running
            continue
        props[key] = {**c, **g, "side": choose(g["z"], c["over"], c["under"], c["weather"]), "at": now.isoformat(timespec="seconds"), "actual": None}
    for key, v in actuals(res).items():
        if key in props:
            props[key]["actual"] = v if v is not None else "void"
    if json.dumps(props, sort_keys=True) == before and os.path.exists(path):
        print("NFL model: nothing new.")
        return None
    report = dict(version=1, policy=POLICY, mode="shadow_only", updated=now.isoformat(timespec="seconds"), startedOn=START,
                  note="Not shown on the site. New model vs the live NFL rule (Strong + Good) on the same props at the same Hard Rock prices, frozen before kickoff. "
                       "Replay Dec 3-21: new 170-135 (+11.1u), live rule 69-47 (+12.3u). Switch only if the new model wins on fresh games. Stats: nflverse (CC BY 4.0).",
                  record=summary(props), props=props)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
        f.write("\n")
    r = report["record"]
    print(f"NFL model: {len(got)} new props read of {len(fresh)}; {r['captured']} captured, {r['graded']} graded; new {r['newModel']}; live {r['liveRule']}")
    return report


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--root", default=".")
    a.add_argument("--cache")
    o = a.parse_args()
    run(o.root, o.cache)
