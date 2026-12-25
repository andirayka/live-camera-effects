import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countFrame, emptyStats, resumeStats } from '../src/core/frameStats.ts';

const BUDGET = 1000 / 30;
/** Sensor times in ms, each drawn `delay` ms after it was captured, on a clock with another zero. */
const run = (frames: [sensorMs: number, delay: number][], from = emptyStats()) =>
  frames.reduce((stats, [ms, delay]) => countFrame(stats, ms * 1e6, ms + delay - 5_000_000, BUDGET), from);

test('a steady camera drops nothing', () => {
  const stats = run([[1000, 20], [1033, 21], [1067, 20], [1100, 22]]);
  assert.deepEqual([stats.shown, stats.dropped, stats.late], [4, 0, 0]);
});

test('jitter below half a budget is not a dropped frame', () => {
  assert.equal(run([[1000, 20], [1000 + BUDGET * 1.45, 20]]).dropped, 0);
  assert.equal(run([[1000, 20], [1000 + BUDGET * 1.55, 20]]).dropped, 1);
});

test('a gap of three budgets is two dropped frames', () => {
  const stats = run([[1000, 20], [1100, 20], [1133, 20]]);
  assert.deepEqual([stats.shown, stats.dropped], [3, 2]);
});

test('late means more than one budget slower than the fastest frame', () => {
  const stats = run([[1000, 20], [1033, 52], [1067, 60]]);
  assert.equal(stats.late, 1); // 32 ms extra is within the 33.3 ms budget, 40 ms is not
  assert.ok(Math.abs(stats.delayMs - 40) < 1e-6);
});

test('two clocks with different zeros do not make a frame late', () => {
  const stats = countFrame(countFrame(emptyStats(), 9e15, 5, BUDGET), 9e15 + BUDGET * 1e6, 5 + BUDGET, BUDGET);
  assert.equal(stats.late, 0);
});

test('time in the background is not counted as dropped frames', () => {
  const before = run([[1000, 20], [1033, 20]]);
  const after = run([[61_000, 20], [61_033, 20]], resumeStats(before));
  assert.deepEqual([after.shown, after.dropped, after.late], [4, 0, 0]);
});
