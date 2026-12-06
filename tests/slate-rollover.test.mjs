import test from "node:test";
import assert from "node:assert/strict";
import {shouldBuild} from "../scripts/slate-rollover.mjs";
const check=(date,winter)=>{
 assert.equal(shouldBuild("5 4 * * *",Date.parse(date)),!winter);
 assert.equal(shouldBuild("5 5 * * *",Date.parse(date)),winter);
};
test("winter and summer each have exactly one midnight slot",()=>{
 check("2026-12-06T06:00:00Z",true);
 check("2026-07-01T06:00:00Z",false);
});
test("daylight saving transition dates use offset at the scheduled instant",()=>{
 check("2026-03-08T09:00:00Z",true);
 check("2026-03-09T09:00:00Z",false);
 check("2026-11-01T09:00:00Z",false);
 check("2026-11-02T09:00:00Z",true);
});
test("manual, odds-triggered and ordinary scheduled builds are not blocked",()=>{
 for(const s of ["","0 0,8,12,16,20 * * *",undefined])assert.equal(shouldBuild(s,0),true);
});
test("runner delay does not turn a midnight build into a skipped build",()=>{
 assert.equal(shouldBuild("5 5 * * *",Date.parse("2026-12-06T07:30:00Z")),true);
 assert.equal(shouldBuild("5 4 * * *",Date.parse("2026-12-06T07:30:00Z")),false);
});
