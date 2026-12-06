// Decide which UTC cron represents the Eastern midnight rollover.
import {pathToFileURL} from "node:url";
import path from "node:path";
export function shouldBuild(schedule, now=Date.now()){
 const hour={"5 4 * * *":4,"5 5 * * *":5}[schedule];
 // Manual dispatch, odds-triggered dispatch, and ordinary refreshes stay unchanged.
 if(hour!==4&&hour!==5)return true;
 const d=new Date(now);
 if(!Number.isFinite(d.getTime()))throw new Error("Invalid schedule clock");
 // Evaluate the scheduled slot, not the runner's actual start hour: queues may delay it.
 d.setUTCHours(hour,5,0,0);
 return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"}).format(d)==="00";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 console.log("run="+shouldBuild(process.env.BUILD_SCHEDULE||""));
}
