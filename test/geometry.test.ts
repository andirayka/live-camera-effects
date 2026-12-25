import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bufferToOutput, mapPoint, photoSize, uprightSize } from '../src/core/geometry.ts';
import type { Orientation, Source } from '../src/core/geometry.ts';

// Nothing here is square or centred, so a swapped width and height or a wrong mirror moves the point.
const buffer = (orientation: Orientation, mirrored = false): Source => ({ width: 1280, height: 720, orientation, mirrored });
const near = (actual: { x: number; y: number }, x: number, y: number) => {
  assert.ok(Math.abs(actual.x - x) < 1e-6 && Math.abs(actual.y - y) < 1e-6, `got ${actual.x}, ${actual.y}; want ${x}, ${y}`);
};

test('a quarter turn swaps width and height, a half turn does not', () => {
  assert.deepEqual(uprightSize(buffer('left')), { width: 720, height: 1280 });
  assert.deepEqual(uprightSize(buffer('right')), { width: 720, height: 1280 });
  assert.deepEqual(uprightSize(buffer('up')), { width: 1280, height: 720 });
  assert.deepEqual(uprightSize(buffer('down')), { width: 1280, height: 720 });
});

// The buffer point (100, 30) is near the top left corner of the buffer.
const cases: [Orientation, boolean, number, number][] = [
  ['up', false, 100, 30],
  ['up', true, 1180, 30],
  ['down', false, 1180, 690],
  ['down', true, 100, 690],
  ['left', false, 690, 100],
  ['left', true, 30, 100],
  ['right', false, 30, 1180],
  ['right', true, 690, 1180],
];
for (const [orientation, mirrored, x, y] of cases) {
  test(`${orientation}${mirrored ? ', mirrored' : ''}: the point lands where the upright picture has it`, () => {
    const source = buffer(orientation, mirrored);
    near(mapPoint(bufferToOutput(source, uprightSize(source)), 100, 30), x, y);
  });
}

test('a taller output fills the height and crops the sides equally', () => {
  // Upright 720x1280 into 1080x2400: scale 1.875, so 1350 wide, 135 lost on each side.
  const m = bufferToOutput(buffer('left'), { width: 1080, height: 2400 });
  near(mapPoint(m, 0, 720), -135, 0); // upright top left
  near(mapPoint(m, 1280, 0), 1215, 2400); // upright bottom right
});

test('a wider output fills the width and crops top and bottom equally', () => {
  // Upright 1280x720 into 2400x1080: scale 1.875, so 1350 high, 135 lost at top and bottom.
  const m = bufferToOutput(buffer('up'), { width: 2400, height: 1080 });
  near(mapPoint(m, 0, 0), 0, -135);
  near(mapPoint(m, 1280, 720), 2400, 1215);
});

test('the photo has the shape of the preview at camera resolution', () => {
  assert.deepEqual(photoSize(buffer('left'), { width: 1080, height: 2400 }), { width: 576, height: 1280 });
  assert.deepEqual(photoSize(buffer('up'), { width: 2400, height: 1080 }), { width: 1280, height: 576 });
});

for (const orientation of ['up', 'right', 'down', 'left'] as const) {
  for (const mirrored of [false, true]) {
    test(`photo and preview show the same camera point at the same place (${orientation}, mirrored: ${mirrored})`, () => {
      const source = buffer(orientation, mirrored);
      const preview = { width: 1080, height: 2220 };
      const photo = photoSize(source, preview);
      for (const [x, y] of [[0, 0], [100, 30], [1280, 0], [311, 702]] as const) {
        const a = mapPoint(bufferToOutput(source, preview), x, y);
        const b = mapPoint(bufferToOutput(source, photo), x, y);
        // Rounding the photo to whole pixels may move a point by up to one photo pixel.
        assert.ok(Math.abs((a.x / preview.width) * photo.width - b.x) <= 1);
        assert.ok(Math.abs((a.y / preview.height) * photo.height - b.y) <= 1);
      }
    });
  }
}
