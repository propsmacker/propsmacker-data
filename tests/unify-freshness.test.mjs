import test from "node:test";
import assert from "node:assert/strict";
import {assessFreshness as check} from "../scripts/unify-freshness.mjs";
const now=Date.parse("2026-12-06T20:00:00Z"),iso=t=>new Date(t).toISOString(),feed={bookmaker:"hardrockbet",updated:iso(now-2*36e5),games:[{start:iso(now+36e5),props:[{}]}]},usage={month:"2026-12",calls:46};
test("near-game recovery uses budget reserve and avoids stale but distant pulls",()=>{
 const p=check(feed,usage,now);assert.equal(p.pregame,true);assert.equal(p.recover,true);assert.equal(p.reserve,161); // Sun Dec 6: 3 slots left today + 25 days x 6 + 3 later Sunday 3:40 pulls + 5 spare
 assert.equal(check({...feed,games:[{start:iso(now+5*36e5),props:[{}]}]},usage,now).recover,false);
 assert.equal(check(feed,{...usage,calls:76},now).recover,true);assert.equal(check(feed,{...usage,calls:77},now).recover,false);
 assert.equal(check(feed,null,now).recover,false);
 assert.equal(check(feed,{...usage,calls:240},now).recover,false);
});
test("fresh, completed, invalid and outage feeds are distinguished",()=>{
 assert.equal(check({...feed,updated:iso(now-1000)},usage,now).reason,null);
 assert.equal(check({...feed,games:[{...feed.games[0],live:true}]},usage,now).pregame,false);
 assert.equal(check({...feed,updated:iso(now-10*36e5)},usage,now).reason,"outage");
 assert.equal(check({...feed,bookmaker:"other"},usage,now).invalid,true);
 assert.equal(check({...feed,updated:iso(now+1000)},usage,now).invalid,true);
 assert.equal(check({...feed,games:[{start:iso(now+36e5),props:[]}]},usage,now).invalid,true);
});
test("schedule slots match the lines workflow and stop counting runs already past",async()=>{
 const fs=await import("node:fs"),{PULL_SLOTS,remainingSlots}=await import("../scripts/unify-freshness.mjs");
 const y=fs.readFileSync(".github/workflows/pull-lines.yml","utf8"),cr=[...y.matchAll(/cron: "(\d+) (\d+) \* \* (\*|\d)"/g)].map(m=>m[3]==="*"?[+m[2],+m[1]]:[+m[2],+m[1],+m[3]]);
 assert.deepEqual([...cr].map(String).sort(),[...PULL_SLOTS].map(String).sort());
 assert.equal(remainingSlots(Date.parse("2026-12-13T17:37:00Z")),3);assert.equal(remainingSlots(Date.parse("2026-12-13T03:00:00Z")),5);
 const p=check({...feed,updated:"2026-12-13T11:10:00Z",games:[{start:"2026-12-13T18:00:00Z",props:[{}]}]},{month:"2026-12",calls:100},Date.parse("2026-12-13T16:20:00Z"));
 assert.equal(p.pregame,true);assert.equal(p.recover,true);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {planPull} from "../scripts/unify-freshness.mjs";

const sunday={bookmaker:"hardrockbet",updated:"2026-12-20T10:25:10.734Z",
 games:["13:00","18:00"].map(t=>({start:"2026-12-20T"+t+":00Z",props:[{}]}))};
const ledger={month:"2026-12",calls:159}, clock=t=>Date.parse("2026-12-20T"+t+"Z");

test("Dec 20 replay catches the NHL window despite a 45-minute delay, and the NFL window",()=>{
 const wf=fs.readFileSync(".github/workflows/feed-watchdog.yml","utf8");
 assert.match(wf,/cron: "7 11-21 \* \* \*"/);
 assert.match(wf,/--ref main -f watchdog_recovery=true/);
 for(const t of ["10:44:56","13:00:36","14:56:42"])assert.equal(check(sunday,ledger,clock(t)).recover,false);
 for(const t of ["12:07","12:52","16:07","16:52","17:07","17:52"]){
  const p=check(sunday,ledger,clock(t));
  assert.equal(p.reason,"pregame",t);assert.equal(p.recover,true,t);
 }
 const advisory=check(sunday,ledger,clock("14:56:42"));
 assert.equal(advisory.stale,true);assert.equal(advisory.reason,null);
 assert.equal(check(sunday,ledger,clock("18:00")).pregame,false);
});

test("serialized recovery rechecks the latest feed, ledger, month and per-request ceiling",()=>{
 const options={now:clock("16:07"),recovery:true};
 const latest={...sunday,updated:iso(clock("16:02"))};
 assert.deepEqual(planPull(sunday,ledger,options),{calls:159,ceiling:162,reason:"pregame"});
 assert.ok(planPull(latest,ledger,options).skip);
 assert.ok(planPull(sunday,{...ledger,calls:162},options).skip);
 assert.equal(planPull(sunday,{...ledger,calls:161},options).ceiling,164);
 assert.ok(planPull(sunday,ledger,{...options,now:clock("18:01")}).skip);
 for(const usage of [null,{...ledger,month:"2026-00"},{...ledger,month:"2027-01"},{...ledger,calls:-1},{...ledger,calls:"1"}])
  assert.throws(()=>planPull(sunday,usage,options),/Invalid monthly/);
 for(const cap of [0,NaN,241])assert.throws(()=>planPull(sunday,ledger,{...options,cap}),/Invalid monthly/);
 assert.equal(planPull(sunday,{month:"2026-11",calls:240},options).calls,0);
 assert.equal(planPull({games:[null]},ledger,options).reason,"outage");
});

test("only a recent recovery covering the start can replace a nearby regular pull",()=>{
 const updated=iso(clock("16:39")),data={...sunday,updated},u={...ledger,lastRecovery:updated};
 const opts={now:clock("16:49"),scheduled:true};
 assert.ok(planPull(data,u,opts).skip);
 assert.ok(!planPull(data,ledger,opts).skip);
 assert.ok(!planPull(data,u,{...opts,benchmark:true}).skip);
 assert.ok(!planPull(data,u,{...opts,scheduled:false}).skip);
 assert.ok(!planPull(data,u,{...opts,now:clock("17:12")}).skip);
 const earlier=iso(clock("16:25"));
 assert.ok(!planPull({...data,updated:earlier},{...u,lastRecovery:earlier},opts).skip);
});

// The spawned scripts run only in a throwaway directory with a synthetic clock,
// no inherited credentials, and a local fetch stub that records calls.
function isolated(t,script,when,body,extra={}){
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),"ps-recovery-"));
 t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,"lines.json"),JSON.stringify(sunday));
 fs.writeFileSync(path.join(cwd,"usage.json"),JSON.stringify(ledger));
 fs.mkdirSync(path.join(cwd,"player-data"));
 for(const lg of ["nba","nfl","mlb","nhl"]) fs.writeFileSync(path.join(cwd,"player-data",lg+".json"),JSON.stringify({generatedAt:iso(clock(when))}));
 const setup=`
  import fs from "node:fs";
  const RealDate=Date;
  globalThis.Date=class extends RealDate{
   constructor(...args){super(...(args.length?args:[${clock(when)}]))}
   static now(){return ${clock(when)}}
  };
  globalThis.fetch=async url=>{
   fs.appendFileSync("attempts",new URL(url).pathname+"\\n");
   return Response.json(new URL(url).pathname.endsWith("/sports")?
    ["basketball","american football","baseball","ice hockey"].map((sportName,sportId)=>({sportName,sportId})):[]);
  };
  globalThis.setTimeout=fn=>fn();
  await import(${JSON.stringify(new URL("../scripts/"+script,import.meta.url).href)});
 `;
 const run=spawnSync(process.execPath,["--input-type=module","-e",setup,"fixture","health.env"],{cwd,encoding:"utf8",
  env:{GITHUB_OUTPUT:"outputs",WATCHDOG_RECOVERY:"true",ODDSPAPI_KEY:"test-fixture",...extra}});
 const read=f=>fs.existsSync(path.join(cwd,f))?fs.readFileSync(path.join(cwd,f),"utf8"):"";
 body(run,read);
}
test("expired recovery skips provider and downstream rebuild, advisory cannot print healthy",t=>{
 isolated(t,"pull-lines.mjs","13:00:36",(run,read)=>{
  assert.equal(run.status,0,run.stderr);assert.equal(read("attempts"),"");assert.equal(read("outputs"),"skipped=true\n");
  assert.deepEqual(JSON.parse(read("usage.json")),ledger);
 });
 isolated(t,"check-feeds.mjs","14:56:42",(run,read)=>{
  assert.equal(run.status,0,run.stderr);assert.match(read("health.env"),/LINES_ADVISORY=1/);
  assert.doesNotMatch(read("health.env"),/LINES_STALE/);assert.doesNotMatch(run.stdout,/Everything is healthy/);
 });
});
test("uncached provider lookups cannot spend the scheduled reserve or overwrite lines on failure",t=>{
 isolated(t,"pull-lines.mjs","12:07",(run,read)=>{
  assert.equal(run.status,1);assert.match(run.stderr,/request limit/);
  assert.equal(read("attempts").trim().split("\n").length,3);
  assert.equal(JSON.parse(read("usage.json")).calls,162);
  assert.deepEqual(JSON.parse(read("lines.json")),sunday);
 });
});
