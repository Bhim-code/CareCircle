import type { PickedFile } from '../../domain/entities/HealthRecord';
import { ApiError } from './ApiError';

/** Reads the file behind an address the browser gave (a blob: or data: link). */
export type ReadFile = (uri: string) => Promise<Blob>;

const CANNOT_READ = 'We could not read that file. Please choose it again.';

const readFromBrowser: ReadFile = async (uri) => {
  const response = await fetch(uri);
  if (!response.ok) throw new ApiError(0, 'file_unreadable', CANNOT_READ);
  return response.blob();
};

async function readBlob(uri: string, read: ReadFile): Promise<Blob> {
  try {
    return await read(uri);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'file_unreadable', CANNOT_READ);
  }
}

/**
 * Adds a chosen document to the upload form in a browser. The picker gives an address
 * (blob:...), not the bytes, and a browser cannot send an address the way the phone can, so the
 * file is read first and the real bytes are sent, with the name and type the person chose.
 */
export function makeWebFileAppender(read: ReadFile = readFromBrowser) {
  return async (form: FormData, file: PickedFile): Promise<void> => {
    const blob = await readBlob(file.uri, read);
    const type = blob.type !== '' ? blob.type : (file.mimeType ?? 'application/octet-stream');
    form.append('file', blob.type === type ? blob : new Blob([blob], { type }), file.name);
  };
}

/** Adds a photo for a written record to the upload form in a browser. */
export function makeWebPhotoAppender(read: ReadFile = readFromBrowser) {
  return async (form: FormData, uri: string): Promise<void> => {
    const blob = await readBlob(uri, read);
    const isPng = blob.type === 'image/png';
    const type = isPng ? 'image/png' : 'image/jpeg';
    form.append('file', blob.type === type ? blob : new Blob([blob], { type }), `photo.${isPng ? 'png' : 'jpg'}`);
  };
}

export const appendWebFile = makeWebFileAppender();
export const appendWebPhoto = makeWebPhotoAppender();
