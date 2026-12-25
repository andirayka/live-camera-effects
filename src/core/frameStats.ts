// Shown, dropped and late frames, worked out from Frame.timestamp (nanoseconds, from the sensor).
// On Android, Vision Camera 5.2.5 never calls onFrameDropped: its implementation is an empty TODO.
// A dropped frame is therefore read from the gap it leaves between two timestamps.

export type FrameStats = {
  shown: number;
  dropped: number;
  late: number;
  /** Sensor time of the last shown frame, in ms. */
  lastSensorMs: number;
  /** The smallest (draw clock - sensor clock) seen. The two clocks may start at different zeros. */
  clockOffsetMs: number;
  /** How much longer the last frame took to reach the screen than the fastest one. */
  delayMs: number;
};

export function emptyStats(): FrameStats {
  'worklet';
  return { shown: 0, dropped: 0, late: 0, lastSensorMs: -1, clockOffsetMs: Infinity, delayMs: 0 };
}

/** After a pause: keep the totals, but do not count the pause itself as dropped frames. */
export function resumeStats(stats: FrameStats): FrameStats {
  'worklet';
  return { ...stats, lastSensorMs: -1, clockOffsetMs: Infinity, delayMs: 0 };
}

/** @param budgetMs the time between two frames at the frame rate the camera session selected */
export function countFrame(stats: FrameStats, timestampNs: number, drawnAtMs: number, budgetMs: number): FrameStats {
  'worklet';
  const sensorMs = timestampNs / 1e6;
  const offset = drawnAtMs - sensorMs;
  const clockOffsetMs = Math.min(stats.clockOffsetMs, offset);
  const delayMs = offset - clockOffsetMs;
  const gap = stats.lastSensorMs < 0 ? budgetMs : sensorMs - stats.lastSensorMs;
  return {
    shown: stats.shown + 1,
    // A gap of 1.4 budgets is jitter; a gap of 3 budgets is two missing frames.
    dropped: stats.dropped + Math.max(0, Math.round(gap / budgetMs) - 1),
    late: stats.late + (delayMs > budgetMs ? 1 : 0),
    lastSensorMs: sensorMs,
    clockOffsetMs,
    delayMs,
  };
}
