import type { PositionSample } from '../types';

export function replayTrack(
  track: PositionSample[],
  onSample: (sample: PositionSample) => void,
  speedup = 10,
): () => void {
  let stopped = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const firstTime = track[0]?.timestamp ?? 0;
  const startWall = Date.now();

  track.forEach((sample) => {
    const delay = Math.max(0, (sample.timestamp - firstTime) / speedup);
    const timer = setTimeout(() => {
      if (!stopped) onSample({ ...sample, timestamp: startWall + (sample.timestamp - firstTime) });
    }, delay);
    timers.push(timer);
  });

  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
  };
}
