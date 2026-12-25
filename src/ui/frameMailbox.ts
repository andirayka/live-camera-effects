import type { Frame } from 'react-native-vision-camera';
import type { Synchronizable } from 'react-native-worklets';

// The camera thread cannot call the UI thread: scheduleOnUI from a worker runtime needs the
// optional Bundle Mode. It could go through the JavaScript thread, but then a busy JavaScript
// thread would stop the preview. So the camera thread leaves its frame here, and the UI thread
// looks for one on every screen refresh. It holds one frame. There is no queue.
export type FrameMailbox = Synchronizable<Frame | null>;

/**
 * Camera thread. A frame that nobody took is thrown away, not kept behind the new one.
 * The camera stops a little after the screen does. Once `closed` is set nobody will take a frame, so
 * it is disposed here. To close: set `closed`, then empty the mailbox.
 */
export function putFrame(mailbox: FrameMailbox, closed: Synchronizable<boolean>, frame: Frame) {
  'worklet';
  mailbox.lock();
  try {
    if (closed.getBlocking()) {
      frame.dispose();
      return;
    }
    mailbox.getBlocking()?.dispose();
    mailbox.setBlocking(frame);
  } finally {
    mailbox.unlock();
  }
}

/** UI thread. The caller must dispose the frame: CameraX delivers the next one only after that. */
export function takeFrame(mailbox: FrameMailbox): Frame | null {
  'worklet';
  mailbox.lock();
  try {
    const frame = mailbox.getBlocking();
    if (frame !== null) mailbox.setBlocking(null);
    return frame;
  } finally {
    mailbox.unlock();
  }
}
