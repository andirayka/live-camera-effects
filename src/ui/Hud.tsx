import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import type { FrameStats } from '../core/frameStats.ts';
import { log } from './log.ts';
import { COLORS } from './theme.tsx';

type Props = { stats: SharedValue<FrameStats>; budgetMs: SharedValue<number>; slow: boolean };

/** Copies the counters to React twice a second. It stops while JavaScript is blocked; they do not. */
export function Hud({ stats, budgetMs, slow }: Props) {
  const [shownStats, setShownStats] = useState(() => stats.value);
  useEffect(() => {
    const timer = setInterval(() => {
      const now = stats.value;
      setShownStats(now);
      log('stats', { shown: now.shown, dropped: now.dropped, late: now.late, delayMs: now.delayMs, sensorMs: now.lastSensorMs, budgetMs: budgetMs.value, slow });
    }, 500);
    return () => clearInterval(timer);
  }, [budgetMs, slow, stats]);
  return (
    <View style={styles.row}>
      <Count label="shown" value={shownStats.shown} />
      <Count label="dropped" value={shownStats.dropped} />
      <Count label="late" value={shownStats.late} />
    </View>
  );
}

const Count = ({ label, value }: { label: string; value: number }) => (
  <View>
    <Text style={styles.value}>{value}</Text>
    <Text style={styles.label}>{label}</Text>
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 26, alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 10, backgroundColor: COLORS.panel },
  value: { color: COLORS.text, fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  label: { color: COLORS.quiet, fontSize: 16 },
});
