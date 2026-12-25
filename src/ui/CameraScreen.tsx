import { Canvas, Image as SkiaImage } from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import { useCallback, useRef, useState } from 'react';
import { Image, PixelRatio, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CameraDevice } from 'react-native-vision-camera';
import { getCurrentThreadId, scheduleOnRN } from 'react-native-worklets';
import { emptyReport } from '../core/blockReport.ts';
import type { BlockReport } from '../core/blockReport.ts';
import type { CameraEvent } from '../core/cameraScreen.ts';
import { clamp01, EFFECTS } from '../core/effect.ts';
import type { EffectInput } from '../core/effect.ts';
import { Hud } from './Hud.tsx';
import { log } from './log.ts';
import { NaiveDriver } from './NaiveDriver.tsx';
import type { NaiveHandle } from './NaiveDriver.tsx';
import { savePhoto } from './savePhoto.ts';
import type { SavedPhoto } from './savePhoto.ts';
import { Button, COLORS } from './theme.tsx';
import { useCameraEffects } from './useCameraEffects.ts';

const BLOCK_MS = 2000;

type Props = {
  device: CameraDevice;
  isActive: boolean;
  running: boolean;
  onCameraEvent: (event: CameraEvent, detail?: string) => void;
  onFlip?: () => void;
};

export function CameraScreen({ device, isActive, running, onCameraEvent, onFlip }: Props) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const panel = [
    styles.panel,
    window.width > window.height ? styles.side : styles.bottom,
    { paddingBottom: insets.bottom + 16, paddingRight: insets.right + 16 },
  ];
  const [effect, setEffect] = useState(1);
  const [naive, setNaive] = useState(false);
  const [sweep, setSweep] = useState(true);
  const [slow, setSlow] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [result, setResult] = useState<{ report: BlockReport; naive: boolean } | null>(null);
  const [photo, setPhoto] = useState<SavedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showFile, setShowFile] = useState(false);
  const naiveDriver = useRef<NaiveHandle>(null);

  const onPhoto = useCallback(async (picture: SkImage) => {
    try {
      const saved = await savePhoto(picture);
      log('photo', saved);
      setPhoto(saved);
    } catch (error) {
      log('photoFailed', { detail: String(error) });
      setPhotoError(String(error));
    }
    setSaving(false);
  }, []);

  const camera = useCameraEffects({ device, isActive, onCameraEvent, onPhoto });
  const { input, sweeping } = camera;

  // The canvas is measured in dp; the GPU surface has one pixel per screen pixel.
  const canvasDp = useSharedValue({ width: 0, height: 0 });
  const rect = useDerivedValue(() => ({ x: 0, y: 0, width: canvasDp.value.width, height: canvasDp.value.height }));

  const changeNaive = useCallback((change: Partial<EffectInput>) => naiveDriver.current?.change(change), []);
  const stopSweep = useCallback(() => setSweep(false), []);
  const naiveOnUI = useSharedValue(false);

  /** From a finger to the shader. In the worklet mode this never leaves the UI thread. */
  const change = useCallback((next: Partial<EffectInput>) => {
    'worklet';
    if (naiveOnUI.value) scheduleOnRN(changeNaive, next);
    else input.value = { ...input.value, ...next };
  }, [changeNaive, input, naiveOnUI]);

  const drag = usePanGesture({
    minDistance: 0,
    onBegin: () => {
      'worklet';
      sweeping.value = false;
      scheduleOnRN(stopSweep);
    },
    onUpdate: (event) => {
      'worklet';
      const { width, height } = canvasDp.value;
      if (width > 0) change({ x: clamp01(event.x / width), y: clamp01(event.y / height) });
    },
  });

  const trackWidth = useSharedValue(1);
  const slide = usePanGesture({
    minDistance: 0,
    onBegin: (event) => {
      'worklet';
      change({ amount: clamp01(event.x / trackWidth.value) });
    },
    onUpdate: (event) => {
      'worklet';
      change({ amount: clamp01(event.x / trackWidth.value) });
    },
  });
  const fill = useAnimatedStyle(() => ({ width: `${input.value.amount * 100}%` }));

  const pickEffect = (index: number) => {
    camera.effect.value = index;
    setEffect(index);
  };
  const pickDriver = (nextNaive: boolean) => {
    naiveOnUI.value = nextNaive;
    sweeping.value = sweep && !nextNaive; // the naive driver runs its own sweep
    setNaive(nextNaive);
    setResult(null);
  };
  const toggleSweep = () => {
    sweeping.value = !sweep && !naive;
    setSweep(!sweep);
  };
  const toggleSlow = () => {
    camera.slowFrames.value = !slow;
    setSlow(!slow);
  };

  const blockJavaScript = () => {
    camera.report.value = emptyReport();
    setResult(null);
    setBlocked(true);
    // Let the banner reach the screen and the reset reach the UI thread, then block.
    setTimeout(() => {
      camera.jsBlocked.setBlocking(true); // not a shared value: that update would wait for this very thread
      const start = performance.now();
      while (performance.now() - start < BLOCK_MS);
      camera.jsBlocked.setBlocking(false);
      const blockedMs = performance.now() - start;
      const report = camera.report.value;
      log('block', {
        ...report, blockedMs, naive,
        threads: { javascript: getCurrentThreadId(), camera: camera.cameraThread.getBlocking(), ui: camera.uiThread.value },
      });
      setResult({ report, naive });
      setBlocked(false);
    }, 250);
  };

  const closePhoto = () => {
    setPhoto(null);
    setPhotoError(null);
    setShowFile(false);
    camera.unfreeze();
  };

  // Going to the background releases the frozen picture, so close the photo with it.
  if (!isActive && (photo !== null || photoError !== null)) {
    setPhoto(null);
    setPhotoError(null);
    setShowFile(false);
  }
  if (!running && saving) setSaving(false); // a photo that was not taken yet is cancelled

  return (
    <View style={StyleSheet.absoluteFill}>
      <GestureDetector gesture={drag}>
        <View
          testID="preview"
          style={StyleSheet.absoluteFill}
          onLayout={({ nativeEvent: { layout } }) => {
            canvasDp.value = { width: layout.width, height: layout.height };
            camera.canvasSize.value = {
              width: PixelRatio.getPixelSizeForLayoutSize(layout.width),
              height: PixelRatio.getPixelSizeForLayoutSize(layout.height),
            };
          }}
        >
          <Canvas style={StyleSheet.absoluteFill}>
            <SkiaImage image={camera.picture} rect={rect} fit="contain" />
          </Canvas>
        </View>
      </GestureDetector>
      {naive && <NaiveDriver ref={naiveDriver} input={input} sweeping={sweep} />}

      {photoError !== null ? (
        <View testID="panel" style={panel}>
          <Text style={styles.heading}>The photo was not saved</Text>
          <Text style={styles.note}>{photoError}</Text>
          <View style={styles.row}>
            <Button id="close-photo" label="Done" onPress={closePhoto} />
          </View>
        </View>
      ) : photo !== null ? (
        <>
          {showFile && <Image testID="saved-file" source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" fadeDuration={0} />}
          <View testID="panel" style={panel}>
            <Text style={styles.heading}>{showFile ? 'Saved file' : 'Preview, held'}</Text>
            <Text style={styles.note}>{photo.width} x {photo.height} px, {Math.round(photo.bytes / 1024)} KB</Text>
            <View style={styles.row}>
              <Button id="show-preview" label="Preview" on={!showFile} onPress={() => setShowFile(false)} />
              <Button id="show-file" label="Saved file" on={showFile} onPress={() => setShowFile(true)} />
              <Button id="close-photo" label="Done" onPress={closePhoto} />
            </View>
          </View>
        </>
      ) : (
        <>
          <View pointerEvents="none" style={[styles.top, { top: insets.top + 12, left: insets.left + 16 }]}>
            <Hud stats={camera.stats} budgetMs={camera.budgetMs} slow={slow} />
            {blocked && <Text style={styles.blocked}>JavaScript is blocked</Text>}
            {result && (
              <Text testID="block-result" style={styles.result}>
                {`JavaScript was busy for 2 s.\n${result.report.frames} frames shown.\nThe effect moved ${result.report.effectMoves} times.`}
              </Text>
            )}
          </View>
          <View testID="panel" style={panel}>
            <View style={styles.row}>
              {EFFECTS.map(({ name }, index) => (
                <Button key={name} id={`effect-${index}`} label={name} on={index === effect} onPress={() => pickEffect(index)} />
              ))}
            </View>
            <View style={styles.row}>
              <Text style={styles.sliderLabel}>{EFFECTS[effect]!.amount}</Text>
              <GestureDetector gesture={slide}>
                <View testID="amount" style={styles.track} onLayout={(e) => { trackWidth.value = e.nativeEvent.layout.width; }}>
                  <Animated.View style={[styles.fill, fill]} />
                </View>
              </GestureDetector>
            </View>
            <View style={styles.row}>
              <Button id="driver-worklet" label="UI thread" on={!naive} onPress={() => pickDriver(false)} />
              <Button id="driver-react" label="React state" on={naive} onPress={() => pickDriver(true)} />
              <Button id="block" label="Block JS" warning onPress={blockJavaScript} disabled={blocked} />
            </View>
            <View style={styles.row}>
              <Button id="sweep" label="Sweep" on={sweep} onPress={toggleSweep} />
              <Button id="slow" label="Slow" on={slow} onPress={toggleSlow} />
              {onFlip && <Button id="flip" label="Flip" onPress={onFlip} />}
              <Button id="shutter" label="Photo" on disabled={saving || !running} onPress={() => { setSaving(true); camera.shutter.value = true; }} />
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', gap: 10, alignItems: 'flex-start' },
  blocked: { color: COLORS.onAccent, backgroundColor: COLORS.warning, fontSize: 24, fontWeight: '800', borderRadius: 14, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 8 },
  result: { color: COLORS.text, backgroundColor: COLORS.panel, fontSize: 22, lineHeight: 30, fontWeight: '700', borderRadius: 14, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 10 },
  panel: { position: 'absolute', right: 0, bottom: 0, gap: 12, paddingLeft: 16, paddingTop: 16, backgroundColor: COLORS.panel },
  bottom: { left: 0 },
  side: { top: 0, width: 400, justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  heading: { color: COLORS.text, fontSize: 28, fontWeight: '800' },
  note: { color: COLORS.quiet, fontSize: 18 },
  sliderLabel: { color: COLORS.text, fontSize: 20, fontWeight: '700', width: 70 },
  track: { flex: 1, height: 44, borderRadius: 14, overflow: 'hidden', backgroundColor: COLORS.button },
  fill: { height: '100%', backgroundColor: COLORS.accent },
});
