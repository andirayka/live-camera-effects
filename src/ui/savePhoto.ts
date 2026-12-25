import { ImageFormat } from '@shopify/react-native-skia';
import type { SkImage } from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';

export type SavedPhoto = { uri: string; width: number; height: number; bytes: number };

/**
 * Encodes on the JavaScript thread: one still picture, already finished, so a delay here is harmless.
 * Resolves only when the file is complete. Otherwise it rejects and leaves no file behind.
 */
export async function savePhoto(photo: SkImage): Promise<SavedPhoto> {
  try {
    const jpeg = photo.encodeToBytes(ImageFormat.JPEG, 95);
    const folder = new Directory(Paths.document, 'photos');
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, `photo-${Date.now()}.jpg`);
    try {
      file.create();
      await file.write(jpeg);
      if (file.size !== jpeg.length) throw new Error('The file is incomplete. Is the storage full?');
    } catch (error) {
      if (file.exists) file.delete();
      throw error;
    }
    return { uri: file.uri, width: photo.width(), height: photo.height(), bytes: file.size };
  } finally {
    photo.dispose();
  }
}
