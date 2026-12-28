import { imagekitPublicKey, isLiveBackend } from './config';
import { supabase, extractEdgeFunctionError } from './supabase';

export interface UploadedPhoto {
  url: string;
  fileId: string;
  filePath: string;
  thumbnailUrl: string;
}

export async function getImageKitAuth(): Promise<{ signature: string; token: string; expire: number }> {
  if (!isLiveBackend || !supabase) {
    throw new Error('ImageKit authentication requires a configured Supabase project.');
  }
  const { data, error } = await supabase.functions.invoke('imagekit-auth');
  if (error) {
    const errMsg = await extractEdgeFunctionError(error, 'ImageKit authentication failed.');
    throw new Error(errMsg);
  }
  return data as { signature: string; token: string; expire: number };
}

export async function uploadToImageKit(file: File, folder = '/rentivo/listings'): Promise<UploadedPhoto> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('File must be 10MB or smaller.');
  }
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Only JPEG, PNG, WebP, or PDF files are allowed.');
  }

  if (!imagekitPublicKey) {
    throw new Error('Photos cannot be added right now. Everything else is saved.');
  }

  const auth = await getImageKitAuth();
  const body = new FormData();
  body.append('file', file);
  body.append('fileName', file.name);
  body.append('publicKey', imagekitPublicKey);
  body.append('signature', auth.signature);
  body.append('expire', String(auth.expire));
  body.append('token', auth.token);
  body.append('folder', folder);
  body.append('useUniqueFileName', 'true');

  const response = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
    method: 'POST',
    body
  });
  if (!response.ok) {
    const errorJson = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(errorJson?.message || 'Photo upload failed. Please try again.');
  }
  const json = await response.json();
  return {
    url: json.url,
    fileId: json.fileId,
    filePath: json.filePath,
    thumbnailUrl: json.thumbnailUrl || json.url
  };
}

/** Makes a phone photo small enough for a slow connection. Redrawing it also drops the location a phone hides inside. */
export async function shrinkPhoto(file: File, longest = 2000): Promise<File> {
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, longest / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
