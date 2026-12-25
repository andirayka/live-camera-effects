import { Skia } from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import { useCallback, useEffect, useState } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { useCamera, useFrameOutput, useOrientation } from 'react-native-vision-camera';
import type { CameraDevice, Frame } from 'react-native-vision-camera';
import { createSynchronizable, getCurrentThreadId, scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { addFrame, emptyReport } from '../core/blockReport.ts';
import type { CameraEvent } from '../core/cameraScreen.ts';
import { sweepX } from '../core/effect.ts';
import type { EffectInput } from '../core/effect.ts';
import { countFrame, emptyStats, resumeStats } from '../core/frameStats.ts';
import { photoSize } from '../core/geometry.ts';
import type { Size, Source } from '../core/geometry.ts';
import { createGpu, drawEffect, releaseGpu, withCameraTexture } from './draw.ts';
import type { Gpu } from './draw.ts';
import { putFrame, takeFrame } from './frameMailbox.ts';

const TARGET_FPS = 30;
const FPS = [{ fps: TARGET_FPS }];
const RESOLUTION = { width: 1280, height: 720 };
const SLOW_FRAME_MS = 100;

type Options = {
  device: CameraDevice;
  isActive: boolean;
  onCameraEvent: (event: CameraEvent, detail?: string) => void;
  /** Receives the finished picture in CPU memory. Called only for a photo, never for the preview. */
  onPhoto: (photo: SkImage) => void;
};

export function useCameraEffects({ device, isActive, onCameraEvent, onPhoto }: Options) {
  // Read by the camera thread or written during a JavaScript block, so these cannot wait for a
  // scheduled update. A Synchronizable is shared memory with a lock.
  const [shared] = useState(() => ({
    mailbox: createSynchronizable<Frame | null>(null),
    closed: createSynchronizable(false),
    jsBlocked: createSynchronizable(false),
    cameraThread: createSynchronizable(''),
  }));
  const { mailbox, closed, jsBlocked, cameraThread } = shared;

  // These live on the UI thread.
  const picture = useSharedValue<SkImage | null>(null);
  const gpu = useSharedValue<Gpu | null>(null);
  const canvasSize = useSharedValue<Size>({ width: 0, height: 0 }); // physical pixels
  const input = useSharedValue<EffectInput>({ x: 0.5, y: 0.4, amount: 0.6 });
  const effect = useSharedValue(1);
  const sweeping = useSharedValue(true);
  const shutter = useSharedValue(false);
  const frozen = useSharedValue(false);
  const slowFrames = useSharedValue(false);
  const budgetMs = useSharedValue(1000 / TARGET_FPS);
  const stats = useSharedValue(emptyStats());
  const report = useSharedValue(emptyReport());
  const uiThread = useSharedValue('');
  const running = useSharedValue(false);

  // ---- camera thread ----
  const onFrame = useCallback((frame: Frame) => {
    'worklet';
    if (cameraThread.getDirty() === '') cameraThread.setBlocking(getCurrentThreadId());
    putFrame(mailbox, closed, frame);
  }, [cameraThread, closed, mailbox]);

  const output = useFrameOutput({
    targetResolution: RESOLUTION,
    pixelFormat: 'native', // stays in GPU memory
    dropFramesWhileBusy: true, // CameraX KEEP_ONLY_LATEST: one frame in work, only the newest waits
    onFrame,
  });

  // ---- UI thread, once per screen refresh ----
  const drawNewestFrame = useCallback(() => {
    'worklet';
    const frame = takeFrame(mailbox);
    if (frame === null) return;
    try {
      const size = canvasSize.value;
      if (!running.value || frozen.value || size.width === 0) return;
      if (slowFrames.value) {
        // Stands in for a slow GPU. It must be here, after the mailbox: on the camera thread it would
        // slow the camera down as well, and a queue in place of the mailbox could never fill up.
        const end = performance.now() + SLOW_FRAME_MS;
        while (performance.now() < end);
      }
      if (gpu.value !== null && (gpu.value.preview.width() !== size.width || gpu.value.preview.height() !== size.height)) {
        releaseGpu(gpu.value); // the screen was turned
        gpu.value = null;
      }
      if (gpu.value === null) gpu.value = createGpu(size);
      const { program, preview } = gpu.value;

      const timestamp = frame.timestamp;
      const source: Source = {
        width: frame.width, height: frame.height, orientation: frame.orientation, mirrored: frame.isMirrored,
      };
      if (sweeping.value) input.value = { ...input.value, x: sweepX(timestamp / 1e6) };
      const values = input.value;

      withCameraTexture(frame, (camera) => {
        'worklet';
        const last = picture.value;
        picture.value = drawEffect(program, preview, camera, source, effect.value, values);
        last?.dispose();

        if (shutter.value) {
          // Same frame, same values, same function. Only the size is different.
          shutter.value = false;
          const { width, height } = photoSize(source, size);
          const surface = Skia.Surface.MakeOffscreen(width, height);
          if (surface === null) throw new Error('No GPU memory for the photo');
          const photo = drawEffect(program, surface, camera, source, effect.value, values);
          const onCpu = photo.makeNonTextureImage();
          photo.dispose();
          surface.dispose();
          if (onCpu === null) throw new Error('The photo could not be read back from the GPU');
          frozen.value = true; // keep the matching preview on screen while the user looks at it
          scheduleOnRN(onPhoto, onCpu);
        }
      });

      if (uiThread.value === '') uiThread.value = getCurrentThreadId();
      stats.value = countFrame(stats.value, timestamp, performance.now(), budgetMs.value);
      if (jsBlocked.getBlocking()) report.value = addFrame(report.value, timestamp, values.x);
    } catch (error) {
      running.value = false; // otherwise the same error would come back on every refresh
      scheduleOnRN(onCameraEvent, 'failed', String(error));
    } finally {
      frame.dispose();
    }
  }, [
    budgetMs, canvasSize, effect, frozen, gpu, input, jsBlocked, mailbox, onCameraEvent, onPhoto,
    picture, report, running, shutter, slowFrames, stats, sweeping, uiThread,
  ]);
  useFrameCallback(drawNewestFrame);

  useEffect(() => {
    if (!isActive) return undefined;
    scheduleOnUI(() => {
      'worklet';
      closed.setBlocking(false);
      stats.value = resumeStats(stats.value);
      running.value = true;
    });
    // In the background, or gone: give back every GPU object and the frame that may still wait.
    return () => {
      scheduleOnUI(() => {
        'worklet';
        running.value = false;
        closed.setBlocking(true);
        takeFrame(mailbox)?.dispose();
        picture.value?.dispose();
        picture.value = null;
        if (gpu.value !== null) releaseGpu(gpu.value);
        gpu.value = null;
        frozen.value = false;
        shutter.value = false;
      });
    };
  }, [closed, frozen, gpu, isActive, mailbox, picture, running, shutter, stats]);

  const unfreeze = useCallback(() => {
    scheduleOnUI(() => {
      'worklet';
      stats.value = resumeStats(stats.value);
      shutter.value = false; // a second tap that came while the picture was held
      frozen.value = false;
    });
  }, [frozen, shutter, stats]);

  // ---- JavaScript thread: starting, stopping and errors only ----
  useCamera({
    device,
    isActive,
    outputs: [output],
    constraints: FPS,
    orientationSource: 'custom', // set below from the interface, which is what the canvas follows
    mirrorMode: device.position === 'front' ? 'on' : 'off',
    onSessionConfigSelected: (config) => {
      budgetMs.value = 1000 / (config.selectedFPS ?? TARGET_FPS);
    },
    onStarted: () => onCameraEvent('started'),
    onStopped: () => onCameraEvent('stopped'),
    onInterruptionStarted: () => {
      shutter.value = false; // otherwise the photo would be taken whenever the camera comes back
      onCameraEvent('interrupted');
    },
    onInterruptionEnded: () => {
      scheduleOnUI(() => {
        'worklet';
        stats.value = resumeStats(stats.value);
      });
      onCameraEvent('interruptionEnded');
    },
    onError: (error) => onCameraEvent('failed', error.message),
  });
  const orientation = useOrientation('interface') ?? 'up';
  useEffect(() => {
    output.outputOrientation = orientation;
  }, [orientation, output]);

  return {
    picture, canvasSize, input, effect, sweeping, shutter, unfreeze, stats, report, budgetMs,
    slowFrames, jsBlocked, cameraThread, uiThread,
  };
}
