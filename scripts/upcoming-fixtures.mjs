// Only games that haven't started: P$ never saves or shows a line for a game in progress.
export function upcomingFixtures(fixtures, book, cutoff, now = Date.now()) {
  return (fixtures || []).filter(f => {
    const start = Date.parse(f.startTime);
    return !!f.bookmakerOdds?.[book] && (f.statusId ?? 0) === 0 && start > now && start < cutoff;
  });
}
