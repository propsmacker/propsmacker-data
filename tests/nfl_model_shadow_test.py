import importlib.util, json, os, tempfile, unittest
from datetime import datetime, timezone
spec = importlib.util.spec_from_file_location("m", os.path.join(os.path.dirname(__file__), "../scripts/nfl-model-shadow.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
NOW = datetime(2026, 12, 24, 15, tzinfo=timezone.utc)

def pick(**x):
    return {**dict(lg="nfl", pid="1", eid="9", n="A B", team="HOU", opp="PHI", k="receptions", dir="over", line=3.5, rating="Good", time="2026-12-25T01:15Z",
                   features=dict(overOdds=-110, underOdds=-110, weatherRisk="none")), **x}

class T(unittest.TestCase):
    def test_choose(self):
        self.assertEqual(m.choose(.65, -110, -110), "over")
        self.assertEqual(m.choose(.35, -110, -110), "under")
        self.assertIsNone(m.choose(.52, -110, -110))
        self.assertIsNone(m.choose(.65, -110, -110, "high"))
        self.assertIsNone(m.choose(.65, 150, -180))

    def test_only_games_not_started(self):
        c = m.candidates({"a": pick(), "b": pick(pid="2", time="2026-12-24T14:00Z"), "c": pick(pid="3", lg="nba")}, NOW)
        self.assertEqual(list(c), ["nfl|9|1|receptions"])
        self.assertEqual(c["nfl|9|1|receptions"]["live"], "over")

    def test_research_only_is_not_a_live_pick(self):
        p = pick(dir="under"); p["features"]["researchOnly"] = True
        self.assertIsNone(m.candidates({"a": p}, NOW)["nfl|9|1|receptions"]["live"])

    def test_freeze_then_grade(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(d + "/picks-log"); os.makedirs(d + "/picks-results")
            w = lambda f, x: json.dump(x, open(os.path.join(d, f), "w"))
            w("picks-log/2026-12-24.json", {"picks": {"a": pick()}})
            fake = lambda c, _: {k: dict(week=16, m=2., z=.3) for k in c}
            r = m.run(d, now=NOW, predictor=fake)
            self.assertEqual(r["props"]["nfl|9|1|receptions"]["side"], "under")
            q = pick(line=9.5); w("picks-log/2026-12-24.json", {"picks": {"a": q}})
            w("picks-results/2026-12-24.json", {"results": {"nfl|9|1|receptions|over": {"v": 5, "r": "W", "verification": {"final": True}}}})
            r = m.run(d, now=NOW, predictor=lambda *_: self.fail("already captured"))
            self.assertEqual(r["props"]["nfl|9|1|receptions"]["line"], 3.5)
            self.assertEqual((r["record"]["newModel"]["lost"], r["record"]["liveRule"]["won"]), (1, 1))
            self.assertIsNone(m.run(d, now=NOW, predictor=fake))

unittest.main()
