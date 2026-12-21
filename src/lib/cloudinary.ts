/// <reference types="vite/client" />

export function isValidImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function uploadImageToCloudinary(
  dataUrlOrFile: string | File,
  folder: string = 'dd_university_chemistry'
): Promise<string> {
  // 1. Try server-side proxy first (supports signed uploads securely without exposing secrets)
  if (typeof dataUrlOrFile === 'string') {
    try {
      const response = await fetch('/api/cloudinary/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: dataUrlOrFile, folder }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const result = await response.json();
        if (response.ok && result?.url) {
          return result.url as string;
        }
        // If backend is available and returned a specific error (and no client preset exists), throw it
        const clientCloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
        const clientPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
        if (!clientCloudName || !clientPreset) {
          throw new Error(result?.error || 'Cloudinary upload failed.');
        }
      }
    } catch (err: any) {
      const clientCloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
      const clientPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
      if (!clientCloudName || !clientPreset) {
        throw err;
      }
    }
  }

  // 2. Fallback to direct unsigned browser upload (useful for static hosts like Vercel)
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !uploadPreset) {
    throw new Error(
      'Cloudinary is not configured yet. Please set your Cloudinary environment variables or paste your Cloudinary photo URL directly.'
    );
  }

  const formData = new FormData();
  formData.append('file', dataUrlOrFile);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', folder);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  const data = await response.json();
  if (!response.ok || !data?.secure_url) {
    throw new Error(data?.error?.message || 'Failed to upload image to Cloudinary.');
  }

  return data.secure_url as string;
}

export function isValidVideoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const MAX_VIDEO_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB (Cloudinary free plan video limit)

export async function uploadVideoToCloudinary(
  file: File,
  folder: string = 'dd_university_chemistry/intro',
  onProgress?: (percent: number) => void
): Promise<string> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Please choose a valid video file (MP4, WebM, MOV, etc.).');
  }

  if (file.size > MAX_VIDEO_SIZE_BYTES) {
    throw new Error('Video file is larger than 100 MB. Please compress it or paste a Cloudinary video URL.');
  }

  let uploadTarget:
    | { mode: 'signed'; cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string }
    | { mode: 'unsigned'; cloudName: string; uploadPreset: string; folder: string }
    | null = null;

  // 1. Try server-side signing so API secret never leaves the server
  try {
    const signResp = await fetch('/api/cloudinary/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder }),
    });
    const contentType = signResp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await signResp.json();
      if (signResp.ok && data?.cloudName) {
        uploadTarget = data;
      } else {
        const clientCloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
        const clientPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
        if (!clientCloudName || !clientPreset) {
          throw new Error(data?.error || 'Cloudinary signing failed.');
        }
      }
    }
  } catch (err: any) {
    const clientCloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
    const clientPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
    if (!clientCloudName || !clientPreset) {
      throw err;
    }
  }

  // 2. Fallback to unsigned browser upload (e.g., static Vercel deploy)
  if (!uploadTarget) {
    const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
    const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
    if (!cloudName || !uploadPreset) {
      throw new Error(
        'Cloudinary is not configured yet. Please configure Cloudinary variables or paste a Cloudinary video URL directly.'
      );
    }
    uploadTarget = { mode: 'unsigned', cloudName, uploadPreset, folder };
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', uploadTarget.folder);

  if (uploadTarget.mode === 'signed') {
    formData.append('api_key', uploadTarget.apiKey);
    formData.append('timestamp', String(uploadTarget.timestamp));
    formData.append('signature', uploadTarget.signature);
  } else {
    formData.append('upload_preset', uploadTarget.uploadPreset);
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${uploadTarget.cloudName}/video/upload`;

  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const result = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && result?.secure_url) {
          resolve(result.secure_url as string);
        } else {
          reject(new Error(result?.error?.message || 'Failed to upload video to Cloudinary.'));
        }
      } catch {
        reject(new Error('Unexpected response from Cloudinary while uploading video.'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading video to Cloudinary.'));
    };

    xhr.send(formData);
  });
}
