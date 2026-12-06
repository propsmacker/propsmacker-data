import test from "node:test";
import assert from "node:assert/strict";
import {weatherClass,coverage,evaluate} from "../scripts/evolution-weather.mjs";
const at="2026-12-06T17:00:00Z",stamp=Date.parse(at),kick="2026-12-06T18:00:00Z";
const wx={status:"ok",source:"Open-Meteo model",location:"city forecast",live:false,at:stamp-60000,w:5,gust:8,precip:0,snow:0,pp:10,thunder:false};
const cls=w=>weatherClass(w,stamp,Date.parse(kick));
test("only fresh modeled pregame forecasts qualify, and different weather regimes are distinguished",()=>{
 assert.equal(cls(wx),"other_outdoor");assert.equal(cls({...wx,pp:70}),"rain_forecast");
 assert.equal(cls({...wx,w:18}),"wind_forecast");assert.equal(cls({...wx,snow:1}),"snow_forecast");
 assert.equal(cls({...wx,thunder:true}),"severe_forecast");assert.equal(cls({status:"indoor"}),"indoor_reported");
 assert.equal(cls({status:"unknown"}),"unknown");assert.equal(cls(null),"not_captured");
 for(const w of [{...wx,at:stamp+1},{...wx,at:stamp-21*60000},{...wx,live:true},{...wx,pp:null},{...wx,source:"unverified"}])assert.equal(cls(w),"invalid");
 assert.equal(weatherClass(wx,Date.parse(kick),Date.parse(kick)),"invalid");
});
const c=(eid,w)=>({lg:"nfl",eid,time:kick,features:{weather:w}});
test("coverage counts events not props, flags inconsistent or missing weather",()=>{
 const h=coverage([c("1",wx),c("1",wx),c("2",null),c("3",wx),c("3",{...wx,pp:70}),{...c("4",wx),time:at}],at);
 assert.equal(h.events,3);assert.equal(h.candidates,5);assert.deepEqual(h.classes,{other_outdoor:1,not_captured:1,inconsistent:1});
});
const pick={lg:"nfl",model:"sim10k-v2",dir:"over",eid:"1",pid:"2",k:"passingYards",time:kick,line:200.5,prob:.6,fair:.5,first:{at,line:200.5,prob:.6,price:-110,overOdds:-110,underOdds:-110},features:{weather:{...wx,pp:75},hasBook:true,bookLineMatches:true}};
const result={r:"W",v:210,at:"2026-12-06T22:00:00Z",verification:{version:1,source:"ESPN event summary + player gamelog",final:true}};
test("research includes verified first snapshots only, no automatic calibration for tiny samples",()=>{
 const day="2026-12-06",r=evaluate([{pick,result,day},{pick,result:{...result,verification:null},day},{pick:{...pick,features:{...pick.features,weather:null}},result,day}]);
 assert.equal(r.all.n,1);assert.equal(r.excluded.unverified_or_pending,1);assert.equal(r.excluded.not_captured,1);
 assert.equal(r.byMarketWeather["passingYards|rain_forecast"].holdout.status,"collecting_data");
 assert.equal(r.promotion,"manual_review_only");
});
