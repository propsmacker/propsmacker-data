import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {capture,grade,report,seal,unseal} from "../scripts/nfl-context-shadow.mjs";
const at="2026-12-02T03:00:00Z",p={lg:"nfl",pid:"1",eid:"2",team:"TB",dir:"over",k:"rushingYards",time:"2026-12-04T01:00:00Z",line:50.5,first:{at:"2026-12-01T21:00:00Z",line:50.5},last:{at:"2026-12-02T01:00:00Z",line:50.5,prob:.6}},ctx={pid:"1",event:"2",team:"TB",offenseSignal:1,injury:"agreement_on_concern"},w={signal:1};
test("matched pregame comparisons only",()=>{
 const c=capture(p,ctx,w,at);assert.ok(c);assert.ok(Math.abs(c.snap-.66)<1e-9);
 assert.equal(capture(p,ctx,w,p.time),null);
 assert.equal(capture({...p,last:{...p.last,line:51.5}},ctx,w,at),null);
 assert.equal(capture(p,{...ctx,offenseSignal:null},w,at),null);
 assert.equal(capture(p,{...ctx,injury:"unknown"},w,at).combined,c.snap);
 const g=grade(c,p,{r:"W",v:75,at:"2026-12-04T08:00:00Z"});
 assert.ok(g);assert.equal(report([g],1).status,"collecting_data");
 assert.equal(grade(c,p,{r:"W",v:50.5,at:"2026-12-04T08:00:00Z"}),null);
});
test("encrypted ledger round trip and wrong key rejection",()=>{
 const key=randomBytes(32),value={candidate:capture(p,ctx,w,at)},encrypted=seal(value,key);
 assert.deepEqual(unseal(encrypted,key),value);
 assert.throws(()=>unseal(encrypted,randomBytes(32)));
 assert.notEqual(seal(value,key).iv,encrypted.iv);
});
