import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addFrame, emptyReport } from '../src/core/blockReport.ts';
import { clamp01, sweepX, uniforms } from '../src/core/effect.ts';
import { SHADER } from '../src/core/shader.ts';

test('the sweep goes out and back, and stays on the screen', () => {
  assert.equal(sweepX(0), 0.1);
  assert.ok(Math.abs(sweepX(1000) - 0.5) < 1e-9);
  assert.ok(Math.abs(sweepX(2000) - 0.9) < 1e-9);
  assert.ok(Math.abs(sweepX(3000) - 0.5) < 1e-9);
  assert.equal(sweepX(4000), 0.1);
});

test('a finger that leaves the picture stops at its edge', () => {
  assert.deepEqual([clamp01(-0.2), clamp01(0.3), clamp01(1.7)], [0, 0.3, 1]);
});

test('uniforms are sent in the order the shader declares them', () => {
  const declared = [...SHADER.matchAll(/uniform (float2?) (\w+);/g)].map(([, type, name]) => `${type} ${name}`);
  assert.deepEqual(declared, ['float2 size', 'float2 point', 'float amount', 'float effect']);
  assert.deepEqual(uniforms(2, { x: 0.25, y: 0.75, amount: 0.6 }, 1080, 2400), [1080, 2400, 0.25, 0.75, 0.6, 2]);
});

test('the block report counts frames and effect moves separately', () => {
  let moving = emptyReport();
  let frozen = emptyReport();
  for (const [i, x] of [0.1, 0.2, 0.3, 0.4].entries()) {
    moving = addFrame(moving, (1000 + i * 33) * 1e6, x);
    frozen = addFrame(frozen, (1000 + i * 33) * 1e6, 0.1);
  }
  assert.deepEqual([moving.frames, moving.effectMoves], [4, 3]);
  assert.deepEqual([frozen.frames, frozen.effectMoves], [4, 0]);
  assert.equal(moving.lastSensorMs - moving.firstSensorMs, 99);
});

test('files under src/core stay free of React Native imports', () => {
  for (const file of ['geometry', 'frameStats', 'effect', 'blockReport', 'cameraScreen', 'shader']) {
    assert.doesNotMatch(readFileSync(`src/core/${file}.ts`, 'utf8'), /from '(react|@shopify)/);
  }
});
