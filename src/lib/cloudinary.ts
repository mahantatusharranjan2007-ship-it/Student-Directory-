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
