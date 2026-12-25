import { useEffect, useImperativeHandle, useState } from 'react';
import type { Ref } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { sweepX } from '../core/effect.ts';
import type { EffectInput } from '../core/effect.ts';

export type NaiveHandle = { change: (change: Partial<EffectInput>) => void };
type Props = { ref: Ref<NaiveHandle>; input: SharedValue<EffectInput>; sweeping: boolean };

/**
 * The control in the comparison: the effect value lives in React state. Every change needs the
 * JavaScript thread twice, to set the state and to render, so a busy thread stops the effect.
 */
export function NaiveDriver({ ref, input, sweeping }: Props) {
  const [value, setValue] = useState<EffectInput>(() => input.value);
  useImperativeHandle(ref, () => ({ change: (change) => setValue((old) => ({ ...old, ...change })) }), []);

  useEffect(() => {
    if (!sweeping) return undefined;
    let request = 0;
    const tick = () => {
      setValue((old) => ({ ...old, x: sweepX(performance.now()) }));
      request = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(request);
  }, [sweeping]);

  useEffect(() => {
    input.value = value;
  }, [input, value]);
  return null;
}
