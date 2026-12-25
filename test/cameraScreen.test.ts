import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextHealth, screenFor, shouldRun } from '../src/core/cameraScreen.ts';
import type { CameraEvent, CameraHealth } from '../src/core/cameraScreen.ts';

const after = (...events: CameraEvent[]) => events.reduce<CameraHealth>(nextHealth, 'starting');

test('refused once asks again, refused permanently points to the settings', () => {
  assert.equal(screenFor('not-determined', true, 'starting'), 'askPermission');
  assert.equal(screenFor('denied', true, 'running'), 'openSettings');
  assert.equal(screenFor('restricted', true, 'running'), 'openSettings');
});

test('no camera is told apart from a camera that is starting', () => {
  assert.equal(screenFor('authorized', false, 'starting'), 'noCamera');
  assert.equal(screenFor('authorized', true, 'starting'), 'starting');
});

test('another app takes the camera and gives it back, in either event order', () => {
  assert.equal(after('started', 'stopped', 'interrupted'), 'interrupted');
  assert.equal(after('started', 'interrupted', 'stopped'), 'interrupted');
  assert.equal(after('started', 'interrupted', 'stopped', 'interruptionEnded', 'started'), 'running');
  assert.equal(after('started', 'interrupted', 'stopped', 'started', 'interruptionEnded'), 'running');
});

test('a failed camera stays failed until the user retries', () => {
  assert.equal(after('started', 'failed', 'stopped'), 'failed');
  assert.equal(after('started', 'failed', 'stopped', 'retry'), 'starting');
});

test('the camera is open only with permission, in the foreground, and not after a failure', () => {
  assert.equal(shouldRun('authorized', 'active', 'running'), true);
  assert.equal(shouldRun('authorized', 'active', 'interrupted'), true); // CameraX is retrying
  assert.equal(shouldRun('authorized', 'background', 'running'), false);
  assert.equal(shouldRun('authorized', 'active', 'failed'), false);
  assert.equal(shouldRun('denied', 'active', 'running'), false);
});
