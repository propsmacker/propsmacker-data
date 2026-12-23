// NBA shot profiles from ESPN play-by-play (Dec 21, 2026), using real shots from Spurs at Pelicans, Dec 20.
import test from "node:test";
import assert from "node:assert/strict";
import {zoneOf,profileGame,threeFeet} from "../scripts/shot-profiles.mjs";
const P=(type,text,pa,made,xy,ids)=>({shootingPlay:true,type:{text:type},text,pointsAttempted:pa,scoringPlay:made,coordinate:xy,participants:ids.map(id=>({athlete:{id}}))});
const shots=[
  P("Driving Layup Shot","Yves Missi misses driving layup",2,false,{x:25,y:2},["5061589"]),
  P("Floating Jump Shot","Yves Missi makes 8-foot floating jump shot (Michael Porter Jr. assists)",2,true,{x:28,y:8},["5061589","4278104"]),
  P("Alley Oop Dunk Shot","Victor Wembanyama makes 3-foot alley oop dunk (Devin Vassell assists)",2,true,{x:28,y:2},["5104157","4395630"]),
  P("Pullup Jump Shot","Jeremiah Fears misses 17-foot pullup jump shot",2,false,{x:34,y:15},["5144091"]),
  P("Free Throw - 1 of 2","Victor Wembanyama makes free throw 1 of 2",1,true,{x:-214748340,y:-214748365},["5104157"]),
  P("Step Back Jump Shot","Jeremiah Fears makes 26-foot step back three point jumper",3,true,{x:10,y:20},["5144091"]),
];
test("zones: rim, short, mid-range, three, free throw",()=>{
  assert.deepEqual(shots.map(zoneOf),["rim","short","rim","mid","ft","three"]);
});
test("per-player made/attempted by zone, plus assisted makes",()=>{
  const g=profileGame({plays:[...shots,{shootingPlay:false,text:"Timeout"}]});
  assert.deepEqual(g["5061589"],{rim:[0,1],short:[1,1],mid:[0,0],three:[0,0],ft:[0,0],ast:1});
  assert.deepEqual(g["5104157"],{rim:[1,1],short:[0,0],mid:[0,0],three:[0,0],ft:[1,1],ast:1});
  assert.deepEqual(g["5144091"].three,[1,1]);assert.deepEqual(g["5144091"].mid,[0,1]);
  assert.equal(g["4278104"],undefined); // the passer isn't the shooter
});

test("deep threes: 28 feet and out count, normal threes and buzzer heaves don't",()=>{
  const t=(ft,made)=>P("Jump Shot",`Stephen Curry ${made?"makes":"misses"} ${ft}-foot three point jumper`,3,made,{x:10,y:28},["3975"]);
  const g=profileGame({plays:[t(26,true),t(28,true),t(31,false),t(62,false),P("Jump Shot","Stephen Curry misses three point jumper",3,false,{x:1,y:1},["3975"])]})["3975"];
  assert.deepEqual(g.three,[2,5]);assert.deepEqual(g.far,[2,3,85]);assert.deepEqual(g.deep,[1,2]);assert.equal(threeFeet({text:"makes layup"}),null);
});
