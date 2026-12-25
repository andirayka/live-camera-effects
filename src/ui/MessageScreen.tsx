import { StyleSheet, Text, View } from 'react-native';
import { Button, COLORS } from './theme.tsx';

type Props = { id: string; title: string; body: string; action?: { label: string; onPress: () => void } };

/** One state, one sentence, at most one thing to do. */
export function MessageScreen({ id, title, body, action }: Props) {
  return (
    <View testID={id} style={styles.screen}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      {action && <View style={styles.action}><Button id={`${id}-action`} label={action.label} onPress={action.onPress} on /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, justifyContent: 'center', padding: 28, gap: 16, backgroundColor: COLORS.background },
  title: { color: COLORS.text, fontSize: 38, fontWeight: '800' },
  body: { color: COLORS.quiet, fontSize: 21, lineHeight: 30 },
  action: { flexDirection: 'row', marginTop: 12 },
});
