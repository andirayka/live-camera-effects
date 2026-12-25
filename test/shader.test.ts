// Runs the real shader in Skia's CPU build (CanvasKit, a dependency of React Native Skia), with the
// real matrix. It proves the program and the geometry agree; it says nothing about a phone's GPU.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { before, test } from 'node:test';
import type { CanvasKit, Image } from 'canvaskit-wasm';
import { uniforms } from '../src/core/effect.ts';
import type { EffectInput } from '../src/core/effect.ts';
import { bufferToOutput, photoSize } from '../src/core/geometry.ts';
import type { Size, Source } from '../src/core/geometry.ts';
import { SHADER } from '../src/core/shader.ts';

const source: Source = { width: 640, height: 360, orientation: 'left', mirrored: false };
const preview: Size = { width: 540, height: 1110 };
let kit: CanvasKit;
let camera: Image;

/** A stand-in camera frame: smooth colours, with a bright block near one corner only. */
function cameraFrame(): Image {
  const pixels = new Uint8Array(source.width * source.height * 4);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      const block = x > 60 && x < 160 && y > 60 && y < 140;
      pixels.set(block ? [255, 255, 255, 255] : [x / 5, y / 3, 90, 255], (y * source.width + x) * 4);
    }
  }
  const info = { width: source.width, height: source.height, colorType: kit.ColorType.RGBA_8888, alphaType: kit.AlphaType.Opaque, colorSpace: kit.ColorSpace.SRGB };
  return kit.MakeImage(info, pixels, source.width * 4)!;
}

function render(effect: number, input: EffectInput, output: Size, from = source) {
  const program = kit.RuntimeEffect.Make(SHADER, (error) => assert.fail(error))!;
  const child = camera.makeShaderOptions(kit.TileMode.Clamp, kit.TileMode.Clamp, kit.FilterMode.Linear, kit.MipmapMode.None, bufferToOutput(from, output));
  const paint = new kit.Paint();
  paint.setShader(program.makeShaderWithChildren(uniforms(effect, input, output.width, output.height), [child]));
  const surface = kit.MakeSurface(output.width, output.height)!;
  surface.getCanvas().drawPaint(paint);
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: output.width, height: output.height, colorType: kit.ColorType.RGBA_8888, alphaType: kit.AlphaType.Unpremul, colorSpace: kit.ColorSpace.SRGB,
  }) as Uint8Array;
  surface.delete();
  /** Colour at a relative position. */
  return (x: number, y: number) => {
    const i = (Math.floor(y * output.height) * output.width + Math.floor(x * output.width)) * 4;
    return [...pixels.slice(i, i + 3)] as [number, number, number];
  };
}

before(async () => {
  const load = createRequire(import.meta.url)('canvaskit-wasm') as () => Promise<CanvasKit>;
  kit = await load();
  camera = cameraFrame();
});

test('before the line the picture is the camera, turned the right way', () => {
  const at = render(0, { x: 1, y: 0.5, amount: 0.5 }, preview);
  // Buffer (110, 100) turned clockwise is upright (260, 110) of 360x640. Scaled by 1110/640 and
  // with the sides cropped, that is (398.7, 190.8) of 540x1110.
  assert.deepEqual(at(398.7 / 540, 190.8 / 1110), [255, 255, 255]);
  assert.notDeepEqual(at(1 - 398.7 / 540, 190.8 / 1110), [255, 255, 255]); // a wrong mirror lands here
});

test('mirroring moves the block to the other side', () => {
  const at = render(0, { x: 1, y: 0.5, amount: 0.5 }, preview, { ...source, mirrored: true });
  assert.deepEqual(at(1 - 398.7 / 540, 190.8 / 1110), [255, 255, 255]);
});

test('the line separates before from after', () => {
  const plain = render(0, { x: 1, y: 0.5, amount: 0.5 }, preview);
  const split = render(0, { x: 0.5, y: 0.5, amount: 0.5 }, preview);
  assert.deepEqual(split(0.3, 0.6), plain(0.3, 0.6));
  assert.notDeepEqual(split(0.8, 0.6), plain(0.8, 0.6));
  assert.deepEqual(split(0.5, 0.6), [255, 255, 255]);
});

for (const effect of [0, 1, 2]) {
  test(`effect ${effect}: the photo matches the preview at another size`, () => {
    const input = { x: 0.35, y: 0.3, amount: 0.7 };
    const a = render(effect, input, preview);
    const b = render(effect, input, photoSize(source, preview));
    let total = 0;
    let count = 0;
    for (let y = 0.01; y < 1; y += 0.02) {
      for (let x = 0.01; x < 1; x += 0.02) {
        const [p, q] = [a(x, y), b(x, y)];
        for (let c = 0; c < 3; c++) total += Math.abs(p[c]! - q[c]!);
        count += 3;
      }
    }
    assert.ok(total / count < 4, `mean difference ${(total / count).toFixed(2)} of 255`);
  });

  test(`effect ${effect}: the slider changes the picture`, () => {
    const low = render(effect, { x: 0.35, y: 0.3, amount: 0.1 }, preview);
    const high = render(effect, { x: 0.35, y: 0.3, amount: 0.9 }, preview);
    let changed = 0;
    for (let y = 0.01; y < 1; y += 0.02) {
      for (let x = 0.01; x < 1; x += 0.02) if (low(x, y).join() !== high(x, y).join()) changed++;
    }
    assert.ok(changed > 50, `${changed} of 2500 points changed`);
  });
}
