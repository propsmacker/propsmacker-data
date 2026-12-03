import test from "node:test";
import assert from "node:assert/strict";
import { etMidnight, nextHour, topList, deviceSplit } from "../scripts/pull-visitors.mjs";

test("Eastern midnight uses the right date and offset in winter and summer", () => {
  assert.deepEqual(etMidnight(new Date("2026-12-04T03:00:00Z")), { day: "2026-12-03", iso: "2026-12-03T00:00:00-05:00" });
  assert.deepEqual(etMidnight(new Date("2026-07-04T16:00:00Z"), 1), { day: "2026-07-03", iso: "2026-07-03T00:00:00-04:00" });
});

test("end time rounds up to the next hour", () => {
  assert.equal(nextHour(new Date("2026-12-03T21:26:40Z")), "2026-12-03T22:00:00Z");
});

test("lists keep totals only and devices group into plain words", () => {
  assert.deepEqual(topList([{ id: "x", name: "Google", count: 4 }, { name: "Dead", count: 0 }]), [{ name: "Google", count: 4 }]);
  assert.deepEqual(topList([{ name: "(unknown)", count: 3 }]), [{ name: "Direct / unknown", count: 3 }]);
  assert.deepEqual(deviceSplit([{ id: "phone", name: "", count: 7 }, { id: "desktophd", count: 2 }, { id: "desktop", count: 1 }, { id: "unknown", count: 1 }]),
    { phone: 7, tablet: 0, computer: 3, unknown: 1 });
  assert.deepEqual(deviceSplit([
    { name: "Phones", count: 5 }, { name: "Large phones, small tablets", count: 1 },
    { name: "Tablets and small laptops", count: 2 }, { name: "Computer monitors", count: 3 }, { name: "(unknown)", count: 1 },
  ]), { phone: 6, tablet: 2, computer: 3, unknown: 1 });
});
