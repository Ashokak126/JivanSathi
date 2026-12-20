import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from './firebase';

const CLOUDINARY_CLOUD_NAME = (import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_UPLOAD_PRESET = (import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB

export function isCloudinaryConfigured(): boolean {
  return Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET);
}

function uploadToCloudinary(
  file: File,
  folderPath: string,
  onProgress?: (percent: number) => void,
): Promise<string> {
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/auto/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  // Keep folder tidy using top-level prefix (e.g. jivansathi/posts)
  const folderParts = folderPath.split('/').slice(0, 2).join('/');
  if (folderParts) {
    formData.append('folder', `jivansathi/${folderParts}`);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0 && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}') as {
          secure_url?: string;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          onProgress?.(100);
          resolve(data.secure_url);
        } else {
          reject(
            new Error(
              data.error?.message ||
                'Cloudinary upload failed. Verify your cloud name and unsigned upload preset.',
            ),
          );
        }
      } catch {
        reject(new Error('Unexpected response from Cloudinary upload service.'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading to Cloudinary. Please try again.'));
    };

    xhr.send(formData);
  });
}

export async function uploadMediaFile(
  storagePath: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<string> {
  const isVideo = file.type.startsWith('video/');
  const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Max size is ${isVideo ? '50 MB for videos' : '10 MB for images'}.`,
    );
  }

  // Primary free option: Cloudinary unsigned upload (no credit card required)
  if (isCloudinaryConfigured()) {
    return uploadToCloudinary(file, storagePath, onProgress);
  }

  // Fallback: Firebase Storage (only works if enabled on Blaze plan)
  const storageRef = ref(storage, storagePath);
  const task = uploadBytesResumable(storageRef, file, {
    contentType: file.type || 'application/octet-stream',
  });

  return new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => {
        if (error.code === 'storage/unauthorized') {
          reject(new Error('Upload blocked by Storage rules. Deploy storage.rules in Firebase Console.'));
        } else if (error.code === 'storage/retry-limit-exceeded' || error.code === 'storage/unknown') {
          reject(
            new Error(
              'Direct uploads need a free Cloudinary preset (set VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET in .env.local), or switch to "Use URL" right now.',
            ),
          );
        } else {
          reject(new Error(error.message || 'Failed to upload media file.'));
        }
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      },
    );
  });
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}
