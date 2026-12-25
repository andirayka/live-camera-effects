import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useCameraDevice, useCameraPermission } from 'react-native-vision-camera';
import { nextHealth, screenFor, shouldRun } from './src/core/cameraScreen.ts';
import type { CameraEvent } from './src/core/cameraScreen.ts';
import { CameraScreen } from './src/ui/CameraScreen.tsx';
import { log } from './src/ui/log.ts';
import { MessageScreen } from './src/ui/MessageScreen.tsx';
import { COLORS } from './src/ui/theme.tsx';

export default function App() {
  const { status, requestPermission } = useCameraPermission();
  const [position, setPosition] = useState<'back' | 'front'>('back');
  const back = useCameraDevice('back');
  const front = useCameraDevice('front');
  const device = position === 'back' ? (back ?? front) : (front ?? back);
  const [health, send] = useReducer(nextHealth, 'starting');
  const [problem, setProblem] = useState('');
  const [appState, setAppState] = useState<string>(AppState.currentState ?? 'active');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  const onCameraEvent = useCallback((event: CameraEvent, detail?: string) => {
    log('camera', { is: event, detail });
    if (detail !== undefined) setProblem(detail);
    send(event);
  }, []);

  const screen = screenFor(status, device !== undefined, health);
  useEffect(() => log('screen', { is: screen }), [screen]);

  const flip = () => {
    setPosition(position === 'back' ? 'front' : 'back');
    send('stopped'); // the old camera's screen is gone, so nobody else reports this
  };
  // Closing the question without an answer also counts as "denied", but then Android does ask again.
  const askOrOpenSettings = async () => {
    if (!(await requestPermission())) await Linking.openSettings();
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        {status === 'authorized' && device !== undefined && health !== 'failed' && (
          <CameraScreen
            key={device.id}
            device={device}
            isActive={shouldRun(status, appState, health)}
            running={health === 'running'}
            onCameraEvent={onCameraEvent}
            onFlip={back && front ? flip : undefined}
          />
        )}
        {screen === 'askPermission' && (
          <MessageScreen
            id="ask" title="Camera effects, live" body="The camera picture is drawn with your effect on this phone. It is saved only when you take a photo."
            action={{ label: 'Allow camera', onPress: () => void requestPermission() }}
          />
        )}
        {screen === 'openSettings' && (
          <MessageScreen
            id="settings" title="The camera is off" body="The effects need the camera. If Android does not ask you again, the settings open: turn the camera on there, under Permissions, then come back."
            action={{ label: 'Allow camera', onPress: () => void askOrOpenSettings() }}
          />
        )}
        {screen === 'noCamera' && <MessageScreen id="no-camera" title="No camera found" body="This device does not report a camera." />}
        {screen === 'failed' && (
          <MessageScreen id="failed" title="The camera stopped" body={problem} action={{ label: 'Try again', onPress: () => onCameraEvent('retry') }} />
        )}
        {screen === 'interrupted' && (
          <View pointerEvents="none" testID="interrupted" style={styles.notice}>
            <Text style={styles.noticeText}>Another app is using the camera. The picture comes back when it is free.</Text>
          </View>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  notice: { position: 'absolute', left: 16, right: 16, top: '35%', borderRadius: 18, padding: 20, backgroundColor: COLORS.warning },
  noticeText: { color: COLORS.onAccent, fontSize: 24, lineHeight: 32, fontWeight: '800' },
});
