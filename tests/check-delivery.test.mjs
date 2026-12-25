import test from "node:test";import assert from "node:assert/strict";import {assess} from "../scripts/check-delivery.mjs";
const s=(members,backup,nolines)=>({members,backup,nolines,recovered:0});
test("quiet when everyone gets picks, or one phone uses the backup",()=>{assert.deepEqual(assess(s(6,0,0)),[]);assert.deepEqual(assess(s(6,1,0)),[]);assert.deepEqual(assess(s(1,1,0)),[]);assert.deepEqual(assess(s(0,0,0)),[])});
test("one blank board is enough to alert",()=>assert.match(assess(s(6,1,1))[0],/1 person of 6 .*board was blank/s));
test("many people on the backup alerts",()=>{assert.match(assess(s(6,3,0))[0],/3 people of 6/);assert.deepEqual(assess(s(40,3,0)),[])});
