import { Pressable, StyleSheet, Text } from 'react-native';

export const COLORS = {
  background: '#07070C', panel: 'rgba(7,7,12,0.82)', text: '#FFFFFF', quiet: '#B8BACB',
  accent: '#19FFF0', onAccent: '#07070C', button: '#2A2B3A', warning: '#FF4FC3',
};

type ButtonProps = { id: string; label: string; onPress: () => void; on?: boolean; warning?: boolean; disabled?: boolean };

export function Button({ id, label, onPress, on = false, warning = false, disabled = false }: ButtonProps) {
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, on && styles.on, warning && styles.warning, disabled && styles.disabled]}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.label, (on || warning) && styles.onLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flex: 1, minHeight: 52, borderRadius: 14, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.button },
  on: { backgroundColor: COLORS.accent },
  warning: { backgroundColor: COLORS.warning },
  disabled: { opacity: 0.45 },
  label: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  onLabel: { color: COLORS.onAccent },
});
