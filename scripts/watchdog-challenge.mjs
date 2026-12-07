import {assess} from "./sentinel-health.mjs";
const now=Date.parse("2026-12-07T18:00:00Z"),at=new Date(now).toISOString(),iso=h=>new Date(now+h*3600000).toISOString();
const c=(w,l,status="collecting_data")=>({n:w+l,wins:w,losses:l,hitRate:w+l?w/(w+l):null,events:Math.min(w+l,8),status});
const strong=c(7,3),good=c(6,4),rec=c(13,7),weak=c(1,8,"restriction_review"),empty=c(0,0);
const report=()=>({version:1,mode:"shadow_only",asOf:at,byMarket:{"nfl:rushingYards":{strong,good,recommended:rec}}});
const baseline=()=>({inputs:Object.fromEntries(["sentinel-grading","intelligence","evolution","evolution-role","evolution-market","evolution-injury","evolution-learning","evolution-redistribution","evolution-environment","evolution-games","evolution-weather"].map(n=>[n,n==="evolution-weather"?{updated:at,latestSnapshot:{updated:at,events:0,classes:{}}}:{updated:at}])),feeds:{watchdogEnabled:true,marketReliability:report(),latestCandidates:[],unifyContext:{updated:at,leagues:{},availability:{}},integration:{updated:at,leagues:{}},lines:{bookmaker:"hardrockbet",updated:at,games:[]},usage:{month:"2026-12",calls:20},players:{}}});
const candidate=(extras={})=>({lg:"nfl",k:"rushingYards",pid:"synthetic-1",eid:"synthetic-event",dir:"over",time:iso(2),last:{at,ai:85,top:true,line:50.5,price:-110,prob:.62},...extras});
const settled=(grade,units)=>({pick:candidate({line:26.5,first:{at:iso(-4),line:26.5,price:-115,prob:.62,ai:85,top:true},last:{at:iso(-3),line:49.5,price:325},time:iso(-2)}),result:{v:30,r:grade,at:iso(-1),verification:{version:1,source:"ESPN event summary + player gamelog",final:true,participation:"boxscore_active",verifiedAt:iso(-1)},...(units===undefined?{}:{units})}});
const score=(units)=>({version:2,all:{W:1,L:0,P:0,V:0,priced:1,units},strong:{W:1,L:0,P:0,V:0,priced:1,units},topPicks:{W:1,L:0,P:0,V:0,priced:1,units}});
const outStatus={version:1,source:"ESPN",ownStatus:"out",sourceAt:iso(-1),capturedAt:at,line:50.5,side:"over"};
const role={version:1,source:"ESPN",sourceAt:iso(-1),capturedAt:at,line:50.5,side:"over",projectedExposure:4,recentExposure:4,priorExposure:10,probability:.39};
const setWeak=(x,key="nfl:rushingYards",cohort=weak)=>{x.feeds.marketReliability.byMarket[key]={strong:cohort,good:empty,recommended:cohort}};
const cases=[
["01","NFL rushing yards 1–8",x=>setWeak(x),["watchdog_market_nfl:rushingYards_strong"]],
["02","NFL rushing attempts 2–7",x=>setWeak(x,"nfl:rushingAttempts",c(2,7,"restriction_review")),["watchdog_market_nfl:rushingAttempts_strong"]],
["03","Bad category still Strong",x=>{setWeak(x);x.feeds.latestCandidates=[candidate()]},["watchdog_confidence_conflict_nfl:rushingYards"]],
["04","Bad category still featured as Lean",x=>{setWeak(x);x.feeds.latestCandidates=[candidate({last:{at,ai:52,top:true}})]},["watchdog_confidence_conflict_nfl:rushingYards"]],
["05","NBA Good rebounds 7–13",x=>{x.feeds.marketReliability.byMarket["nba:totalRebounds"]={strong:empty,good:c(7,13,"restriction_review"),recommended:c(7,13,"restriction_review")}},["watchdog_market_nba:totalRebounds_good"]],
["06","Reliability report missing",x=>{x.feeds.marketReliability=null},["watchdog_market_feed"]],
["07","Reliability report stale",x=>{x.feeds.marketReliability.asOf=iso(-20)},["watchdog_market_feed"]],
["08","Corrupt win-rate arithmetic",x=>{x.feeds.marketReliability.byMarket["nfl:rushingYards"].strong={...weak,hitRate:.99}},["watchdog_market_integrity"]],
["09","False healthy status on 1–8 record",x=>setWeak(x,"nfl:rushingYards",c(1,8,"collecting_data")),["watchdog_market_nfl:rushingYards_strong"]],
["10","Stale Hard Rock lines near kickoff",x=>{x.feeds.lines.updated=iso(-3);x.feeds.lines.games=[{league:"NFL",start:iso(1),props:[{}]}]},["hard_rock_freshness"]],
["11","Wrong sportsbook feed",x=>{x.feeds.lines.bookmaker="otherbook"},["hard_rock_freshness"]],
["12","Missing expected fixture",x=>{x.feeds.integration.leagues.nfl={expectedFixtures:1,missingCandidateEvents:1,attempt:"captured",sourcePinned:true,linesPinned:true}},["unify_capture_nfl"]],
["13","Missing NFL context",x=>{x.feeds.unifyContext.availability.nfl_context_missing=3},["unify_nfl_context"]],
["14","Unverified minutes restriction",x=>{x.feeds.unifyContext.availability.minutes_restriction_unverified=2},["unify_minutes_verification"]],
["15","High weather risk still Strong",x=>{x.feeds.integration.leagues.nfl={expectedFixtures:1,weatherGradeConflictEvents:1,attempt:"captured",sourcePinned:true,linesPinned:true}},["unify_capture_nfl"]],
["16","New model underperforms market",x=>{x.inputs["evolution-market"].all={n:300,days:20,weights:{"0":{events:35,eventWeightedBrier:.23},"0.5":{eventWeightedBrier:.26}}}},["market_baseline"]],
["17","Simulator captures zero fixtures",x=>{x.inputs["evolution-games"].snapshotHealth={updated:at,leagues:{nfl:{status:"ok",diagnostics:{fixtures:4,simulated:0}}}}},["game_simulation_nfl"]],
["18","Corrupt grade: over 26.5 actual 30 recorded loss",x=>{x.feeds.settledCandidates=[settled("L")]},["watchdog_grade_mismatch"]],
["19","Inflated payout: 26.5 -115 graded at +325",x=>{x.feeds.settledCandidates=[settled("W")];x.feeds.scorecard=score(3.25);x.feeds.scorecardExpected=true},["watchdog_scorecard_price"]],
["20","Same player contradictory over and under",x=>{x.feeds.latestCandidates=[candidate(),candidate({dir:"under"})]},["watchdog_opposite_sides"]],
["21","Matched ESPN out status still recommended",x=>{x.feeds.latestCandidates=[candidate({last:{...candidate().last,injuryContext:outStatus}})]},["watchdog_inactive_player"]],
["22","Material workload divergence requiring wiring review",x=>{x.feeds.latestCandidates=[candidate({first:{...candidate().last},features:{contextAdjustment:0},evolutionRole:role})]},["watchdog_disconnected_usage"]],
["23","Healthy control",x=>{},[]],
["24","One loss only — insufficient evidence",x=>setWeak(x,"nfl:rushingYards",c(0,1)),[]],
["25","Held market now Lean and not featured",x=>{setWeak(x);x.feeds.latestCandidates=[candidate({last:{at,ai:52,top:false}})]},["watchdog_market_nfl:rushingYards_strong"],["watchdog_confidence_conflict_nfl:rushingYards"]],
["26","Different sport not subject to NFL hold",x=>{setWeak(x);x.feeds.latestCandidates=[candidate({lg:"nba"})]},["watchdog_market_nfl:rushingYards_strong"],["watchdog_confidence_conflict_nfl:rushingYards","watchdog_confidence_conflict_nba:rushingYards"]],
["27","Correct first-price scorecard despite later line and price changes",x=>{x.feeds.settledCandidates=[settled("W")];x.feeds.scorecard=score(.87);x.feeds.scorecardExpected=true},[]],
["28","Opposite sides at different times are not simultaneous contradictions",x=>{x.feeds.latestCandidates=[candidate(),candidate({dir:"under",last:{...candidate().last,at:iso(-1)}})]},[]],
["29","Opposite sides at different thresholds are not same-line contradictions",x=>{x.feeds.latestCandidates=[candidate(),candidate({dir:"under",last:{...candidate().last,line:60.5}})]},[]],
["30","Questionable status is not confirmed out",x=>{x.feeds.latestCandidates=[candidate({last:{...candidate().last,injuryContext:{...outStatus,ownStatus:"uncertain"}}})]},[]],
["31","Stale injury observation not asserted current",x=>{x.feeds.latestCandidates=[candidate({last:{...candidate().last,injuryContext:{...outStatus,sourceAt:iso(-13)}}})]},[]],
["32","Workload model agrees with original probability",x=>{x.feeds.latestCandidates=[candidate({first:{...candidate().last},evolutionRole:{...role,probability:.60}})]},[]],
["33","Unverified archived outcome cannot be accepted",x=>{const e=settled("W");e.result.verification.final=false;x.feeds.settledCandidates=[e]},["watchdog_grade_verification"]],
["34","Missing current scorecard not treated as healthy",x=>{x.feeds.scorecardExpected=true},["watchdog_scorecard_missing"]]
];
function runChallenge(assess){return cases.map(([id,name,inject,expected,forbidden=[]])=>{const x=baseline();inject(x);const a=assess(x.inputs,now,{},x.feeds);const alerts=a.checks.filter(q=>["warning","error"].includes(q.status)).map(q=>q.name);const pass=expected.every(k=>alerts.includes(k))&&forbidden.every(k=>!alerts.includes(k))&&(expected.length>0||alerts.length===0);return {id,name,pass,expected,alerts};});}

const results=runChallenge(assess);console.log(JSON.stringify({passed:results.filter(x=>x.pass).length,total:results.length,results},null,2));if(results.some(x=>!x.pass))process.exitCode=1;
