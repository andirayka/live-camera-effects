// The values a finger, the slider or the automatic sweep can change.

export const EFFECTS = [
  { name: 'Thermal', amount: 'Heat' },
  { name: 'Edge glow', amount: 'Glow' },
  { name: 'Lens', amount: 'Bulge' },
] as const;

/** All from 0 to 1, relative to the output, so that preview and photo agree at any size. */
export type EffectInput = {
  /** The before/after line, or the centre of the lens. */
  x: number;
  y: number;
  amount: number;
};

const SWEEP_MS = 4000;

/** Moves from 0.1 to 0.9 and back every 4 seconds. */
export function sweepX(timeMs: number): number {
  'worklet';
  const phase = (timeMs % SWEEP_MS) / SWEEP_MS;
  const triangle = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  return 0.1 + 0.8 * triangle;
}

export function clamp01(value: number): number {
  'worklet';
  return Math.min(1, Math.max(0, value));
}

/** In the order the shader declares them: size, point, amount, effect. */
export function uniforms(effect: number, input: EffectInput, width: number, height: number): number[] {
  'worklet';
  return [width, height, input.x, input.y, input.amount, effect];
}
