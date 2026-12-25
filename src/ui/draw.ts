import { FilterMode, MipmapMode, Skia, TileMode } from '@shopify/react-native-skia';
import type { SkImage, SkRuntimeEffect, SkSurface } from '@shopify/react-native-skia';
import type { Frame } from 'react-native-vision-camera';
import { uniforms } from '../core/effect.ts';
import type { EffectInput } from '../core/effect.ts';
import { bufferToOutput } from '../core/geometry.ts';
import type { Size, Source } from '../core/geometry.ts';
import { SHADER } from '../core/shader.ts';

// Everything here runs on the UI thread, on Skia's OpenGL context for that thread.
// The canvas on screen uses the same context, so it can show the result without a copy to the CPU.

export type Gpu = { program: SkRuntimeEffect; preview: SkSurface };

export function createGpu(size: Size): Gpu {
  'worklet';
  const program = Skia.RuntimeEffect.Make(SHADER);
  const preview = Skia.Surface.MakeOffscreen(size.width, size.height);
  if (program === null || preview === null) throw new Error('The GPU surface or the shader could not be created');
  return { program, preview };
}

export function releaseGpu(gpu: Gpu) {
  'worklet';
  gpu.preview.dispose();
  gpu.program.dispose();
}

/** Wraps the camera's own buffer as a texture, without copying it, while `use` runs. */
export function withCameraTexture(frame: Frame, use: (camera: SkImage) => void) {
  'worklet';
  const buffer = frame.getNativeBuffer();
  let camera: SkImage | null = null;
  try {
    camera = Skia.Image.MakeImageFromNativeBuffer(buffer.pointer);
    use(camera);
  } finally {
    camera?.dispose();
    buffer.release();
  }
}

/** The only place a frame is drawn. The preview and the photo differ in the surface they pass. */
export function drawEffect(
  program: SkRuntimeEffect, surface: SkSurface, camera: SkImage, source: Source, effect: number, input: EffectInput,
): SkImage {
  'worklet';
  const size = { width: surface.width(), height: surface.height() };
  const matrix = Skia.Matrix(bufferToOutput(source, size));
  const child = camera.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Linear, MipmapMode.None, matrix);
  const shader = program.makeShaderWithChildren(uniforms(effect, input, size.width, size.height), [child]);
  const paint = Skia.Paint();
  paint.setShader(shader);
  surface.getCanvas().drawPaint(paint);
  // Wait for the GPU here. After this the camera may write the next frame into the same buffer.
  surface.flush(true);
  paint.dispose();
  shader.dispose();
  child.dispose();
  matrix.dispose();
  return surface.makeImageSnapshot();
}
