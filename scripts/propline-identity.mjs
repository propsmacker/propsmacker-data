// Internal identity and freshness audit. No raw provider data is persisted or printed.
export function matchLineups(dataset,events,lineups,crosswalk,at){
 const lg=dataset.league,t=Date.parse(at),norm=x=>String(x??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
 const unique=(rows)=>rows.length===1?rows[0]:null;
 const report={league:lg,candidates:0,events:0,exactEventId:0,exactMatchupTime:0,eventMissing:0,playerIdMatched:0,uniqueNameOnly:0,confirmed:0,expected:0,staleOrFuture:0,missingPlayer:0,confirmedInactive:0,conflicting:0,missingLineup:0,providerIdMissing:0,missingGameRow:0,missingTeamRow:0,missingRosterId:0,duplicateRosterId:0,rosterNameConflict:0,rosterNameOnly:0,invalidTimestamp:0,futureTimestamp:0,reversedTimestamp:0,oldTeamUpdate:0,unknownStatus:0,unknownRole:0,mergedEventId:0};
 const players=new Set(),games=new Map();
 for(const p of dataset.TP||[]){
  const g=p.t;if(!g||g.live===true||!(Date.parse(g.time)>t&&Date.parse(g.time)<=t+36*36e5))continue;
  const key=String(g.eid)+"|"+p.id;if(players.has(key))continue;players.add(key);report.candidates++;
  if(!games.has(g.eid)){
   report.events++;
   const sides=(dataset.teams||[]).filter(x=>String(x.eid)===String(g.eid));
   const home=unique(sides.filter(x=>x.ha==="home")),away=unique(sides.filter(x=>x.ha==="away"));
   const matched=events.filter(e=>home&&away&&Date.parse(e.commence_time)===Date.parse(g.time)&&norm(e.home_team)===norm(home.name)&&norm(e.away_team)===norm(away.name)&&e.live!==true&&!e.is_outright);
   const exact=matched.filter(e=>String(e.espn_event_id)===String(g.eid));
   const fallback=matched.filter(e=>!e.espn_event_id);
   const event=unique(exact)||(!exact.length?unique(fallback):null);
   if(!event){report.eventMissing++;games.set(g.eid,null);}
   else{
    report[exact.length===1?"exactEventId":"exactMatchupTime"]++;
    const canonical=(lineups.games||[]).filter(x=>String(x.event_id)===String(event.id));
    const aliases=Array.isArray(event.merged_from_event_ids)?event.merged_from_event_ids.map(String):[];
    const alternate=(lineups.games||[]).filter(x=>aliases.includes(String(x.event_id)));
    // An alias is explicit provider evidence; ambiguous or duplicate rows are rejected.
    const lineup=unique([...canonical,...alternate]);if(lineup&&alternate.includes(lineup))report.mergedEventId++;
    games.set(g.eid,lineup);
   }
  }
  const game=games.get(g.eid);if(!game){report.missingLineup++;report.missingGameRow++;continue}
  const team=unique((game.teams||[]).filter(x=>x.home===(g.ha==="home")&&norm(x.team)===norm(g.name)));
  if(!team){report.missingLineup++;report.missingTeamRow++;continue}
  const expectedName=norm(p.n);
  let id=null;
  if(lg==="nfl")id="espn:"+p.id;
  if(lg==="nba"){
   const map=unique(crosswalk.filter(x=>String(x.espn_athlete_id)===String(p.id)&&norm(x.name)===expectedName&&norm(x.team)===norm(g.name)));
   if(map?.player_id)id=String(map.player_id);
  }
  const roster=team.players||[],byName=roster.filter(x=>norm(x.player_name)===expectedName);
  if(!id){report.providerIdMissing++;if(byName.length===1)report.uniqueNameOnly++;continue}
  const matches=roster.filter(x=>String(x.player_id)===id);
  if(matches.length!==1||norm(matches[0].player_name)!==expectedName){report.missingPlayer++;if(!matches.length)report.missingRosterId++;else if(matches.length>1)report.duplicateRosterId++;else report.rosterNameConflict++;if(byName.length===1)report.rosterNameOnly++;continue}
  const row=matches[0];report.playerIdMatched++;
  const since=Date.parse(row.since),updated=Date.parse(team.updated_at),start=Date.parse(g.time);
  if(!(since<=updated&&updated<=t&&t<start&&t-updated<=6*36e5)){report.staleOrFuture++;
   if(!Number.isFinite(since)||!Number.isFinite(updated))report.invalidTimestamp++;
   else if(since>t||updated>t)report.futureTimestamp++;
   else if(since>updated)report.reversedTimestamp++;
   else report.oldTeamUpdate++;
   continue;
  }
  if(!["starter","bench","inactive","active","scratch","goalie","reserve"].includes(row.role)){report.unknownRole++;continue}
  if(row.status==="confirmed"&&team.status==="confirmed"){
   report.confirmed++;if(row.role==="inactive"){report.confirmedInactive++;const inj=(dataset.INJ?.byTeam?.[g.name]||[]).find(x=>String(x.id)===String(p.id));if(inj&&/^(active|available)$/i.test(inj.s))report.conflicting++;}
  }else if(row.status==="expected"||team.status==="expected")report.expected++;else report.unknownStatus++;
 }
 return report;
}
