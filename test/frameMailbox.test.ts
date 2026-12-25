import assert from 'node:assert/strict';
import { test } from 'node:test';
import { putFrame, takeFrame } from '../src/ui/frameMailbox.ts';

/** One thread is enough here, so the lock does nothing. */
const cell = <T>(value: T): any => ({ getBlocking: () => value, setBlocking: (next: T) => { value = next; }, lock() {}, unlock() {} });
const frame = (): any => ({ disposed: 0, dispose() { this.disposed++; } });

test('a frame that nobody took is disposed when the next one arrives', () => {
  const [mailbox, closed, first, second] = [cell(null), cell(false), frame(), frame()];
  putFrame(mailbox, closed, first);
  putFrame(mailbox, closed, second);
  assert.deepEqual([first.disposed, second.disposed], [1, 0]);
  assert.equal(takeFrame(mailbox), second);
  assert.equal(takeFrame(mailbox), null);
});

test('a frame that arrives after closing is disposed at once', () => {
  const [mailbox, closed, late] = [cell(null), cell(true), frame()];
  putFrame(mailbox, closed, late);
  assert.equal(late.disposed, 1);
  assert.equal(takeFrame(mailbox), null);
});
