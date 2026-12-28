import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {TOUCHES,build,evidence} from "../scripts/rule-reviews.mjs";

const config=JSON.parse(fs.readFileSync(new URL("../config/rule-reviews.json",import.meta.url),"utf8"));
const res=r=>({r,v:15,verification:{version:1,source:"ESPN event summary + player gamelog",final:true,status:"STATUS_FINAL",participation:"boxscore_active",verifiedAt:"2026-12-27T10:00:00Z"}});
const pick=o=>({lg:"nfl",dir:"under",k:"receptions",features:{researchOnly:true},first:{line:4.5,price:-110,ai:50,rating:"Lean"},...o});

test("every rule has a check, a start day and a later review date",()=>{
  assert.deepEqual(config.rules.map(r=>r.id).sort(),Object.keys(TOUCHES).sort());
  for(const r of config.rules){assert.match(r.since,/^\d{4}-\d\d-\d\d$/);assert.ok(r.reviewBy>r.since,r.id);assert.ok(["hold","rating"].includes(r.kind))}
});
test("only picks since the rule went live count, and reviews come due on their date",()=>{
  const pairs=[["2026-12-14",pick(),res("W")],["2026-12-20",pick(),res("L")],["2026-12-20",pick({dir:"over"}),res("W")]];
  const at=now=>build(config,pairs,now).rules.find(r=>r.id==="nfl-unders-hold");
  const r=at("2026-12-28T15:00:00Z");
  assert.deepEqual([r.sinceLive.won,r.sinceLive.lost,r.due,r.evidence],[0,1,false,"too_few_picks"]);
  assert.equal(at("2027-01-12T15:00:00Z").due,true);
  assert.equal(at("2027-01-12T02:00:00Z").due,false); // still Jan 11 in New York
});
test("a held group that makes money counts against the hold; a promoted group that loses counts against the rating",()=>{
  const r=(won,lost,units)=>({won,lost,units});
  assert.equal(evidence("hold",r(30,30,-4)),"supports_rule");assert.equal(evidence("hold",r(40,20,12)),"against_rule");
  assert.equal(evidence("rating",r(40,20,12)),"supports_rule");assert.equal(evidence("rating",r(25,30,-8)),"against_rule");
});
