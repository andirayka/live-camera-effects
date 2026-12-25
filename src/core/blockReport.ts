// What the UI thread saw while the JavaScript thread was busy. It is filled in by the draw loop,
// frame by frame, so it cannot be written by the thread that was blocked.

export type BlockReport = {
  frames: number;
  /** Frames whose effect position differed from the frame before. */
  effectMoves: number;
  firstSensorMs: number;
  lastSensorMs: number;
  lastX: number;
};

export function emptyReport(): BlockReport {
  'worklet';
  return { frames: 0, effectMoves: 0, firstSensorMs: 0, lastSensorMs: 0, lastX: 0 };
}

export function addFrame(report: BlockReport, timestampNs: number, x: number): BlockReport {
  'worklet';
  const sensorMs = timestampNs / 1e6;
  const first = report.frames === 0;
  return {
    frames: report.frames + 1,
    effectMoves: report.effectMoves + (!first && x !== report.lastX ? 1 : 0),
    firstSensorMs: first ? sensorMs : report.firstSensorMs,
    lastSensorMs: sensorMs,
    lastX: x,
  };
}
