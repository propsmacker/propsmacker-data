import test from "node:test";
import assert from "node:assert/strict";
import {keyOuts,parseCsv,norm} from "../scripts/nfl-key-outs.mjs";
const g=(id,n,pos,team,weeks,x)=>weeks.map(w=>({player_id:id,player_display_name:n,position:pos,week:String(w),team,attempts:"0",carries:"0",target_share:"0",...x}));
const stats=[...g("q","Joe Milton III","QB","PHI",[13,14,15],{attempts:"30"}),...g("h","Jalen Hurts","QB","PHI",[1,2,3,4,5],{attempts:"30"}),...g("b","Bench Guy","WR","PHI",[14,15],{target_share:"0.03"}),...g("n","Puka Nacua","WR","LA",[7,8,14],{target_share:"0.3"}),...g("w","Healthy Guy","WR","LA",[14,15],{target_share:"0.3"})];
const rosters=[["q","PHI","ACT"],["h","PHI","RES"],["b","PHI","RES"],["n","LA","RES"],["w","LA","ACT"]].map(([gsis_id,team,status])=>({gsis_id,team,status,week:"16"}));
const run=x=>keyOuts({week:16,stats,rosters,reports:[],...x});
test("injured reserve comes from the roster; new means played in the last 3 weeks; bench players don't count",()=>{
  const t=run();assert.deepEqual(t.PHI.map(o=>[o.n,o.isNew]),[["Jalen Hurts",false]]);assert.deepEqual(t.LAR.map(o=>[o.n,o.isNew]),[["Puka Nacua",true]]);
});
test("the injury report and same-day ESPN news both count; ESPN Active clears a player",()=>{
  assert.equal(run({reports:[{gsis_id:"q",week:"16",report_status:"Doubtful"}]}).PHI[0].n,"Joe Milton III");
  assert.equal(run({espn:{PHI:[{n:"Joe Milton",s:"Out"}]}}).PHI[0].status,"Out");
  assert.equal(run({espn:{LAR:[{n:"Puka Nacua",s:"Active"}]}}).LAR,undefined);
});
test("last week's injury report is ignored",()=>assert.equal(run({reports:[{gsis_id:"q",week:"15",report_status:"Out"}]}).PHI.length,1));
test("quoted commas and missing trailing newline parse",()=>assert.deepEqual(parseCsv('a,b,c\n1,"x, ""y""",3',["b","c"]),[{b:'x, "y"',c:"3"}]));
test("suffixes don't block a match",()=>assert.equal(norm("Kenneth Walker III"),norm("Kenneth Walker")));
