# Decisions

Statements about libraries come from reading the installed source, in the versions in the README.

## 1. Vision Camera and Skia, but not `<SkiaCamera>`

Vision Camera 5 gives each frame as a GPU buffer on its own thread. Skia can wrap that buffer as a
texture and run a shader on it. Both are built for the New Architecture. Skia asks for React Native
0.78 or newer. Vision Camera accepts any version, so its package does not promise 0.88 support.

**Rejected:** `<SkiaCamera>` from `react-native-vision-camera-skia`. It would have been less code.
But after drawing, it calls `makeNonTextureImage()`, a copy from GPU to CPU, and then
`scheduleOnRN(updatePreviewTexture, ...)`, which needs the JavaScript thread for each frame.
Those are the two things this app must avoid.

**Rejected:** `react-native-webgpu`. Vision Camera documents a way to import frames into it, but I
would have to write the canvas, photo encoding and render passes that Skia already has.

**Rejected:** my own Kotlin and OpenGL view. It gives the most control, and most of its code would
repeat what these two libraries maintain.

## 2. A one-frame mailbox that the UI thread empties

A worklet on the camera thread may not call `scheduleOnUI`; the Worklets source allows that only
in apps with its optional Bundle Mode on. So the camera thread writes the frame to a `Synchronizable`
(shared memory with a lock), and the UI thread looks there on every screen refresh.

It cannot become a queue. CameraX runs with `KEEP_ONLY_LATEST` and delivers the next frame only
after the last one is disposed, which happens after drawing. If the UI thread is slow, frames are
dropped at the camera, and the delay does not build up.

**Rejected:** a queue. Each frame would be shown, but later and later, and camera buffers would run out.

**The cost:** a frame can wait up to one screen refresh in the mailbox.

## 3. Draw on the UI thread, and wait for the GPU

React Native Skia has one OpenGL context per thread, and its canvas draws on the UI thread. Drawing
the effect there lets the canvas use the result directly. `flush(true)` waits until the GPU is
done, because after `dispose()` the camera may write into that same buffer.

**Rejected:** drawing on the camera thread. It would keep the shader off the UI thread, but moving
the result between two contexts needs either a CPU copy or Skia's `getNativeTextureUnstable`, plus
my own locking of textures. I would revisit this if phone measurements show that the UI thread
is too busy.

## 4. The photo is the frame on the screen, drawn again

The shutter draws the current frame a second time with the same function and values, on a surface
with the camera's resolution. The preview is held on that frame, so the two can be compared.

**Rejected:** Vision Camera's photo output. It has more pixels, but it is another moment with
other processing and possibly another crop, so it could not match the preview exactly.

**Rejected:** a screenshot of the canvas. It matches by definition, but its size depends on the screen.

## 5. Count frames from timestamps

The Android implementation of `setOnFrameDroppedCallback` is empty, so a counter based on it would
always say zero. The gap between two sensor timestamps shows how many frames are missing.
The sensor clock and the app clock may start at different zeros, so "late" is measured against
the fastest frame instead of as an absolute delay.

**Rejected:** estimating the frame interval from recent gaps. If every second frame were dropped,
the estimate would double and the drops would vanish from the count.

## What I did not build

Camera control, buffer import, the canvas, gestures and JPEG encoding come from libraries. There is
no video recording, no gallery export, and nothing for iOS.
