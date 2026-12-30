/** Report deltas, retaining sub-second remainders across focus changes. */
export function activeTimer(now: number, visible: boolean, report: (seconds: number) => void) {
  let last = now;
  let until = visible ? now + 60_000 : now;
  let pending = 0;

  return (at: number, event: 'tick' | 'activity' | 'pause') => {
    // A suspended tab may wake much later than the scheduled tick.
    pending += Math.min(10_000, Math.max(0, Math.min(at, until) - last));
    last = at;
    if (event === 'activity') until = at + 60_000;
    if (event === 'pause') until = at;
    if (event !== 'activity' || pending >= 10_000) {
      const seconds = Math.min(15, Math.floor(pending / 1000));
      if (seconds) {
        pending -= seconds * 1000;
        report(seconds);
      }
    }
  };
}
