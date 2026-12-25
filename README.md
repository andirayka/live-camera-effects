# Live camera effects

Status: built, unit tested, and checked on an Android 16 emulator. Nothing has run on a phone yet.

Vision Camera's ready-made Skia view passes each finished frame through the JavaScript thread, so a
busy thread can hold up its preview. This app draws three shader effects on every camera frame
without that thread, and saves a photo that matches the preview. Android only.

| JavaScript blocked, preview still running | Edge glow, saved photo | Lens, saved photo |
| --- | --- | --- |
| ![The preview while JavaScript is blocked](docs/screenshots/3-block-ui-thread.png) | ![A saved photo with edge glow](docs/screenshots/5-photo-edge-glow.png) | ![A saved photo with the lens](docs/screenshots/5-photo-lens.png) |

The house is the emulator's built-in camera scene.

## What you can try

| Control | What it shows |
| --- | --- |
| Thermal, Edge glow, Lens | Three effects. Drag to move the before/after line or the lens. |
| Slider | Changes a shader value while the camera runs. |
| Block JS | Keeps the JavaScript thread busy for 2 seconds, then reports what the UI thread drew meanwhile. |
| UI thread / React state | The same effect value, driven two ways. With React state it should stop during the block. |
| Slow | Adds 100 ms of work on the UI thread to each frame, like a slow GPU, so that frames must be dropped. Touches lag too. |
| Photo | Holds the preview, saves the photo, and lets you switch between the preview and the saved file. |

## How it works

```
camera thread                 one-frame mailbox           UI thread (once per screen refresh)
CameraX gives a GPU buffer ─► shared memory with a lock ─► wrap buffer as texture ─► shader ─► canvas
        ▲                                                         │                    │
        └──────────── next frame, only after dispose() ◄──────────┘                    └─► photo (same
                                                                                           function, other size)
JavaScript thread: permission, start and stop, buttons, writing the JPEG file. No preview frames.
```

1. Vision Camera runs `onFrame` on its own thread and puts the frame in a
   [mailbox](src/ui/frameMailbox.ts) that holds one frame.
2. On each screen refresh the UI thread takes that frame and draws it with
   [`drawEffect`](src/ui/draw.ts). The camera's buffer is wrapped as a texture, not copied to the CPU.
3. It waits for the GPU, disposes the frame, and only then does CameraX hand over the next one.
   Frames that arrived in between are dropped, except the newest.

**Why not the ready-made `<SkiaCamera>`?** In version 5.2.5 it copies each finished frame to CPU
memory and passes it through the JavaScript thread (`scheduleOnRN(updatePreviewTexture, ...)` in
its `SkiaCamera.tsx`). From that source, a busy JavaScript thread would hold up its preview.
See [decision 1](docs/decisions.md).

**Photo.** The [shader](src/core/shader.ts) measures everything as a share of the output size, and
[`bufferToOutput`](src/core/geometry.ts) handles rotation, mirroring and crop. The photo uses the
same frame, values and function as the preview. Only the output size differs.

**Counting.** On Android, Vision Camera 5.2.5 never calls `onFrameDropped`; the method is an empty
TODO in `HybridFrameOutput.kt`. [`frameStats.ts`](src/core/frameStats.ts) works from `Frame.timestamp`:

- *Shown*: frames that were drawn.
- *Dropped*: frames missing from the gap between two timestamps, at the frame rate the session selected.
- *Late*: frames that took over one frame interval longer to draw than the fastest frame so far.

## Run and verify

You need Node 24, the Android SDK, and for the emulator check
[Maestro](https://maestro.mobile.dev).

```sh
npm ci
npm run check            # typecheck and unit tests
npm run build:apk        # release APK, arm64
DEVICE=emulator-5554 npm run verify:emulator
```

The emulator needs a back camera. Set `hw.camera.back = emulated` or `virtualscene` in the AVD's
`config.ini`, or start it with `-camera-back emulated`. The script stops at once if there is none. On a
new emulator, open its own camera app once and answer the first question, because one step uses that app.

The last run of `verify:emulator` passed ([output](docs/evidence/verify-emulator.log),
[numbers](docs/evidence/verify-results.json)). In the 2 second block the effect moved in 23 of 24 frames
with the UI thread driver, and not once with React state. The emulator has no front camera, so mirroring
is covered by unit tests only. The script asserts that:

- a refused permission is asked again, and a permanent refusal leads to the settings;
- during a 2 second block, frames keep coming at 70% or more of the earlier rate, the effect moves
  in 90% of them with the UI thread driver, and at most once with React state;
- the app's JavaScript log has a hole during the block, and two screenshots taken inside it differ;
- with 100 ms of extra work per frame, more frames are dropped than before, and the average delay stays under
  500 ms instead of growing;
- the saved file and the preview differ by at most 2 of 255 per colour channel on average, and by at
  most 18 in the worst 60 pixel square, for each effect and in landscape, while a mirrored comparison
  exceeds the first limit;
- Android no longer lists the app as a camera client in the background, and the preview returns
  after another app has used the camera.

## What the unit tests prove

`npm run check` runs the real shader with the real matrices in CanvasKit, Skia's build for
Node. It checks orientation, mirroring, the before/after line, and that a photo and a preview of
different sizes agree. That is Skia on a CPU: it says nothing about a phone's GPU or its speed.
[`break-check.txt`](docs/evidence/break-check.txt) lists five deliberate breaks and the tests
that caught them.

## Still to check on a phone

A frame rate from an emulator says nothing about a phone, so this README makes no speed claim.

```sh
adb install -r android/app/build/outputs/apk/release/app-release.apk
adb logcat -s ReactNativeJS:V | grep LCE     # counters twice a second, and one line per block
```

1. Leave each effect running for a minute and read `shown`, `dropped` and `late`.
2. Press Block JS with "UI thread", then with "React state".
3. Take a photo with the back and the front camera, upright and sideways. Switch between Preview and Saved file.
4. In split screen, open another camera app, then close it. The notice should appear and go away.

## Known limits

- The shader pass runs on the UI thread, and that thread waits for the GPU. On a slow GPU this can
  make touches and scrolling stutter. It has not been measured.
- Leaving the app while a photo is being saved and coming straight back can show the photo panel over
  a live preview. Found by reading the code; not reproduced or fixed.
- The JavaScript thread reports that the app went to the background. If it is busy at that moment, the
  camera and the GPU memory are given back only when it is free again: up to 2 seconds with Block JS.
- The dropped count assumes a steady camera. If a phone lowers its frame rate in dim light, the
  missing frames are counted as dropped.
- The photo has the resolution of the video frame (target 1280x720 before the crop), not of the sensor.
- "Late" compares frames with each other. It is not the full delay from light to screen.
- The photo stays in the app's private storage. There is no gallery export.

## Versions

Expo SDK 58, React Native 0.88.2, Vision Camera 5.2.5, React Native Skia 2.14.0, Reanimated 4.7.1,
Worklets 0.13.3, Gesture Handler 3.3.0. MIT license.
