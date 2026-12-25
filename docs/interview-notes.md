# Interview notes

**1. Which thread does what?**
The camera thread receives the frame and leaves it in a mailbox. The UI thread draws it with the
shader. The JavaScript thread handles permission, buttons and the JPEG file.
See [`useCameraEffects.ts`](../src/ui/useCameraEffects.ts).

**2. How do you know JavaScript is not involved?**
"Block JS" keeps that thread busy for 2 seconds, and the draw loop on the UI thread counts frames
meanwhile. The report includes the thread ids. The emulator check also looks for a hole in the
JavaScript log. It passed on an emulator, not yet on a phone. See [`blockReport.ts`](../src/core/blockReport.ts).

**3. Why is `jsBlocked` not a shared value?**
A shared value set from JavaScript is sent later, when the current task ends. Here the task is the
block itself, so the flag would arrive after it. A `Synchronizable` is written at once.
See `blockJavaScript` in [`CameraScreen.tsx`](../src/ui/CameraScreen.tsx).

**4. What happens when a frame takes too long?**
CameraX waits until the frame is disposed. It keeps only the newest frame that arrived meanwhile.
So the picture skips, but it does not fall further behind. See [decision 2](decisions.md).

**5. Why do you wait for the GPU before disposing the frame?**
The texture is the camera's own buffer. If it goes back too early, the camera can overwrite it
while the shader still reads it. The cost is that the UI thread waits. See [`draw.ts`](../src/ui/draw.ts).

**6. How does the photo match the preview?**
Same frame, same values, same function. The shader uses shares of the size instead of pixels, and
the matrix is computed for each output size. Tests render both sizes and compare them.
See [`geometry.ts`](../src/core/geometry.ts) and [`shader.test.ts`](../test/shader.test.ts).

**7. Why must mirroring come after rotation?**
The sensor's buffer usually lies on its side. Flipping left and right in the buffer would flip top
and bottom on the screen. The tests use an off-centre point in a 1280x720 buffer, so the wrong
order gives another answer. See [`geometry.test.ts`](../test/geometry.test.ts).

**8. What is weak about this design?**
The shader runs on the UI thread, so a slow GPU could make touches stutter. I have no phone numbers
yet. If they are bad, I would draw on the camera thread and share textures between the two contexts.
See [decision 3](decisions.md).
