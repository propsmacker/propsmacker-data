// Only games that haven't started: P$ never saves or shows a line for a game in progress.
export function upcomingFixtures(fixtures, book, cutoff, now = Date.now()) {
  return (fixtures || []).filter(f => {
    const start = Date.parse(f.startTime);
    return !!f.bookmakerOdds?.[book] && (f.statusId ?? 0) === 0 && start > now && start < cutoff;
  });
}

// P$ keeps a game's props up until 10 minutes after its start time. The feed drops a game once it starts, so its last pregame
// lines are carried over (never a new, in-game price) under "recent". Only the app and the player-data build read "recent".
export const START_GRACE = 10 * 6e4;
export function justStarted(prev, games, now = Date.now()) {
  const ids = new Set((games || []).map(g => g.id)), seen = new Set();
  return [...(prev?.games || []), ...(prev?.recent || [])].filter(g => {
    const start = Date.parse(g?.start);
    if (!g?.id || ids.has(g.id) || seen.has(g.id) || g.live === true || !(start <= now && now < start + START_GRACE)) return false;
    seen.add(g.id); return true;
  }).map(g => ({ ...g, opens: g.opens || Object.fromEntries(Object.entries(prev.opens || {}).filter(([k]) => k.startsWith(g.id + "|"))) }));
}
