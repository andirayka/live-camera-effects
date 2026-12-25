// Where each camera pixel lands in the output. The preview and the saved photo both use
// bufferToOutput(), with a different output size and nothing else different.

export type Size = { width: number; height: number };
/** How the pixels in the buffer are turned, in Vision Camera's words (see Frame.orientation). */
export type Orientation = 'up' | 'right' | 'down' | 'left';
export type Source = Size & { orientation: Orientation; mirrored: boolean };
/** Row-major 3x3, the layout Skia expects: x' = m[0]x + m[1]y + m[2], y' = m[3]x + m[4]y + m[5]. */
export type Matrix = number[];

/** The buffer's size after it is turned upright. A quarter turn swaps width and height. */
export function uprightSize(source: Source): Size {
  'worklet';
  const quarterTurn = source.orientation === 'left' || source.orientation === 'right';
  return quarterTurn
    ? { width: source.height, height: source.width }
    : { width: source.width, height: source.height };
}

/** Turns the buffer upright, mirrors it if asked, then fills the output and crops what sticks out. */
export function bufferToOutput(source: Source, output: Size): Matrix {
  'worklet';
  const { width: w, height: h } = source;
  // Each row pair maps a buffer point (x, y) to an upright point.
  let m: Matrix;
  if (source.orientation === 'left') m = [0, -1, h, 1, 0, 0]; // turn 90 degrees clockwise
  else if (source.orientation === 'right') m = [0, 1, 0, -1, 0, w]; // 90 degrees counter-clockwise
  else if (source.orientation === 'down') m = [-1, 0, w, 0, -1, h];
  else m = [1, 0, 0, 0, 1, 0];

  const upright = uprightSize(source);
  // Mirror after turning, so it always flips left and right as the user sees them.
  if (source.mirrored) m = [-m[0]!, -m[1]!, upright.width - m[2]!, m[3]!, m[4]!, m[5]!];

  const scale = Math.max(output.width / upright.width, output.height / upright.height);
  const dx = (output.width - upright.width * scale) / 2;
  const dy = (output.height - upright.height * scale) / 2;
  return [
    m[0]! * scale, m[1]! * scale, m[2]! * scale + dx,
    m[3]! * scale, m[4]! * scale, m[5]! * scale + dy,
    0, 0, 1,
  ];
}

/** The largest photo with the preview's shape that needs no upscaling of camera pixels. */
export function photoSize(source: Source, preview: Size): Size {
  'worklet';
  const upright = uprightSize(source);
  const scale = Math.max(preview.width / upright.width, preview.height / upright.height);
  return { width: Math.round(preview.width / scale), height: Math.round(preview.height / scale) };
}

export function mapPoint(m: Matrix, x: number, y: number) {
  'worklet';
  return { x: m[0]! * x + m[1]! * y + m[2]!, y: m[3]! * x + m[4]! * y + m[5]! };
}
