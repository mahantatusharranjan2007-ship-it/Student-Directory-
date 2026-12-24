import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { uploadImageToCloudinary } from './cloudinary';

export interface MigrationResult {
  ok: boolean;
  quotaExceeded: boolean;
  scanned: number;
  migrated: number;
  alreadyUrls: number;
  failed: number;
  message: string;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const memoryCache: Record<string, CacheEntry<any>> = {};

// Tracks whether the Express /api backend is present (e.g., AI Studio / Node server)
// vs static SPA hosting (e.g., Vercel) where /api/* returns 404 or index.html.
let apiBackendStatus: 'unknown' | 'available' | 'unavailable' = 'unknown';

function getCached<T>(key: string): T | null {
  const entry = memoryCache[key];
  if (entry && Date.now() - entry.timestamp < CACHE_TTL) {
    return entry.data as T;
  }
  return null;
}

function setCached<T>(key: string, data: T): void {
  memoryCache[key] = {
    data,
    timestamp: Date.now(),
  };
}

function invalidateCacheStartsWith(prefix: string): void {
  for (const key of Object.keys(memoryCache)) {
    if (key.startsWith(prefix)) {
      delete memoryCache[key];
    }
  }
}

type ApiFetchResult<T> = { ok: true; data: T } | { ok: false };

async function tryApiFetch<T>(url: string, options?: RequestInit): Promise<ApiFetchResult<T>> {
  if (apiBackendStatus === 'unavailable') {
    return { ok: false };
  }

  try {
    const response = await fetch(url, options);
    const contentType = response.headers.get('content-type') || '';

    if (!contentType.includes('application/json')) {
      // Static hosting (e.g., Vercel SPA fallback serving index.html or 404 HTML)
      apiBackendStatus = 'unavailable';
      return { ok: false };
    }

    if (!response.ok) {
      return { ok: false };
    }

    apiBackendStatus = 'available';
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false };
  }
}

export interface ClassGroup {
  id?: string;
  year: number;
  title: string;
  createdAt: number;
  imageUrl?: string;
  imageUrls?: string[];
}

export function getClassCoverUrls(cls?: Partial<ClassGroup> | null): string[] {
  if (!cls) return [];
  const seen = new Set<string>();
  const urls: string[] = [];

  if (Array.isArray(cls.imageUrls)) {
    for (const raw of cls.imageUrls) {
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          urls.push(trimmed);
        }
      }
    }
    return urls;
  }

  if (typeof cls.imageUrl === 'string') {
    const trimmed = cls.imageUrl.trim();
    if (trimmed) {
      urls.push(trimmed);
    }
  }

  return urls;
}

export interface StudentProfile {
  id: number;
  name: string;
  username: string;
  nickname?: string;
  rollNumber: string;
  bio: string;
  imageUrl: string;
  graduationYear: number;
  instagram?: string;
  snapchat?: string;
  tc?: boolean;
  ownerUid: string;
}

export interface Photo {
  id: string;
  studentId: number;
  imageUrl: string;
  createdAt: number;
  ownerUid: string;
}

export interface GlobalSettings {
  isEditingDisabled: boolean;
  introVideoUrl?: string;
}

export const dataService = {
  async getSettings(): Promise<GlobalSettings> {
    const defaultSettings: GlobalSettings = { isEditingDisabled: false, introVideoUrl: '' };
    const cacheKey = 'settings_global';
    const cached = getCached<GlobalSettings>(cacheKey);
    if (cached !== null) return cached;

    const apiRes = await tryApiFetch<GlobalSettings>('/api/settings');
    if (apiRes.ok) {
      const merged = { ...defaultSettings, ...apiRes.data };
      setCached(cacheKey, merged);
      return merged;
    }

    try {
      const snap = await getDoc(doc(db, 'settings', 'global'));
      const data = snap.exists()
        ? { ...defaultSettings, ...(snap.data() as Partial<GlobalSettings>) }
        : defaultSettings;
      setCached(cacheKey, data);
      return data;
    } catch (error) {
      console.warn('Firestore settings fallback:', error);
      return defaultSettings;
    }
  },

  async updateSettings(patch: Partial<GlobalSettings>): Promise<GlobalSettings> {
    const cacheKey = 'settings_global';
    const existing = getCached<GlobalSettings>(cacheKey) || { isEditingDisabled: false, introVideoUrl: '' };
    const merged: GlobalSettings = { ...existing, ...patch };

    try {
      await setDoc(doc(db, 'settings', 'global'), patch, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/global');
    }

    setCached(cacheKey, merged);

    // Best-effort sync of the server's in-memory read cache (never fails the save)
    await tryApiFetch<GlobalSettings>('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });

    return merged;
  },

  async getClasses(): Promise<ClassGroup[]> {
    const fallback: ClassGroup[] = [
      { id: '2024', year: 2024, title: 'Class of 2024-27', createdAt: Date.now() },
      { id: '2025', year: 2025, title: 'Class of 2025', createdAt: Date.now() },
    ];

    const cacheKey = 'classes_list';
    const cached = getCached<ClassGroup[]>(cacheKey);
    if (cached !== null) return cached;

    const apiRes = await tryApiFetch<ClassGroup[]>('/api/classes');
    if (apiRes.ok && Array.isArray(apiRes.data) && apiRes.data.length > 0) {
      setCached(cacheKey, apiRes.data);
      return apiRes.data;
    }

    try {
      const snapshot = await getDocs(collection(db, 'classes'));
      let data: ClassGroup[] = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }));
      data.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
      if (data.length === 0) {
        data = fallback;
      }
      setCached(cacheKey, data);
      return data;
    } catch (error) {
      console.warn('Firestore classes fallback:', error);
      return fallback;
    }
  },

  async getClassByYear(year: string | number): Promise<ClassGroup> {
    const yearStr = String(year);
    const yearNum = Number(year);
    const defaultInfo: ClassGroup = {
      year: isNaN(yearNum) ? 2024 : yearNum,
      title: yearNum === 2024 ? 'Class of 2024-27' : `Class of ${yearStr}`,
      createdAt: Date.now(),
    };

    const cacheKey = `class_${yearStr}`;
    const cached = getCached<ClassGroup>(cacheKey);
    if (cached !== null) return cached;

    const apiRes = await tryApiFetch<ClassGroup>(`/api/classes/${yearStr}`);
    if (apiRes.ok && apiRes.data) {
      setCached(cacheKey, apiRes.data);
      return apiRes.data;
    }

    try {
      const snap = await getDoc(doc(db, 'classes', yearStr));
      const data = snap.exists() ? (snap.data() as ClassGroup) : defaultInfo;
      setCached(cacheKey, data);
      return data;
    } catch (error) {
      console.warn(`Firestore class ${yearStr} fallback:`, error);
      return defaultInfo;
    }
  },

  async createClass(payload: ClassGroup): Promise<ClassGroup> {
    const yearStr = String(payload.year);
    setCached(`class_${yearStr}`, payload);
    invalidateCacheStartsWith('classes_list');

    const apiRes = await tryApiFetch<ClassGroup>('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (apiRes.ok) return apiRes.data;

    try {
      await setDoc(doc(db, 'classes', yearStr), payload);
      return payload;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `classes/${yearStr}`);
    }
  },

  async updateClass(year: string | number, payload: Partial<ClassGroup>): Promise<ClassGroup> {
    const yearStr = String(year);
    const cacheKey = `class_${yearStr}`;
    invalidateCacheStartsWith('classes_list');

    const apiRes = await tryApiFetch<ClassGroup>(`/api/classes/${yearStr}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (apiRes.ok) {
      setCached(cacheKey, apiRes.data);
      return apiRes.data;
    }

    try {
      const existingSnap = await getDoc(doc(db, 'classes', yearStr));
      const mergedPayload: ClassGroup = existingSnap.exists()
        ? { ...(existingSnap.data() as ClassGroup), ...payload }
        : {
            year: Number(year),
            title: `Class of ${yearStr}`,
            createdAt: Date.now(),
            ...payload,
          };

      await setDoc(doc(db, 'classes', yearStr), payload, { merge: true });
      setCached(cacheKey, mergedPayload);
      return mergedPayload;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `classes/${yearStr}`);
    }
  },

  async getProfiles(graduationYear?: number): Promise<StudentProfile[]> {
    const cacheKey = `profiles_list_${graduationYear ?? 'all'}`;
    const cached = getCached<StudentProfile[]>(cacheKey);
    if (cached !== null) return cached;

    const url =
      graduationYear !== undefined
        ? `/api/profiles?graduationYear=${graduationYear}`
        : '/api/profiles';
    const apiRes = await tryApiFetch<StudentProfile[]>(url);
    if (apiRes.ok && Array.isArray(apiRes.data)) {
      setCached(cacheKey, apiRes.data);
      return apiRes.data;
    }

    try {
      const colRef = collection(db, 'profiles');
      const q =
        graduationYear !== undefined
          ? query(colRef, where('graduationYear', '==', Number(graduationYear)))
          : colRef;
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map((d) => d.data() as StudentProfile);
      setCached(cacheKey, data);
      return data;
    } catch (error) {
      console.warn('Firestore profiles fallback:', error);
      return [];
    }
  },

  async getProfileById(id: string | number): Promise<StudentProfile | null> {
    const idStr = String(id);
    const cacheKey = `profile_${idStr}`;
    const cached = getCached<StudentProfile | null>(cacheKey);
    if (cached !== null) return cached;

    const apiRes = await tryApiFetch<StudentProfile | null>(`/api/profiles/${idStr}`);
    if (apiRes.ok) {
      if (apiRes.data !== null) {
        setCached(cacheKey, apiRes.data);
      }
      return apiRes.data;
    }

    try {
      const snap = await getDoc(doc(db, 'profiles', idStr));
      const data = snap.exists() ? (snap.data() as StudentProfile) : null;
      if (data) {
        setCached(cacheKey, data);
      }
      return data;
    } catch (error) {
      console.warn(`Firestore profile ${idStr} fallback:`, error);
      return null;
    }
  },

  async saveProfile(data: StudentProfile): Promise<StudentProfile> {
    const idStr = String(data.id);
    setCached(`profile_${idStr}`, data);
    invalidateCacheStartsWith('profiles_list_');

    const apiRes = await tryApiFetch<StudentProfile>('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (apiRes.ok) return apiRes.data;

    try {
      await setDoc(doc(db, 'profiles', idStr), data, { merge: true });
      return data;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `profiles/${idStr}`);
    }
  },

  async getPhotos(studentId?: string | number): Promise<Photo[]> {
    const cacheKey = `photos_list_${studentId ?? 'all'}`;
    const cached = getCached<Photo[]>(cacheKey);
    if (cached !== null) return cached;

    const url = studentId !== undefined ? `/api/photos?studentId=${studentId}` : '/api/photos';
    const apiRes = await tryApiFetch<Photo[]>(url);
    if (apiRes.ok && Array.isArray(apiRes.data)) {
      setCached(cacheKey, apiRes.data);
      return apiRes.data;
    }

    try {
      const colRef = collection(db, 'photos');
      const q =
        studentId !== undefined
          ? query(colRef, where('studentId', '==', Number(studentId)))
          : colRef;
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map((d) => d.data() as Photo);
      data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setCached(cacheKey, data);
      return data;
    } catch (error) {
      console.warn('Firestore photos fallback:', error);
      return [];
    }
  },

  async uploadPhoto(photo: Photo): Promise<Photo> {
    invalidateCacheStartsWith('photos_list_');

    const apiRes = await tryApiFetch<Photo>('/api/photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(photo),
    });
    if (apiRes.ok) return apiRes.data;

    try {
      await setDoc(doc(db, 'photos', photo.id), photo);
      return photo;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `photos/${photo.id}`);
    }
  },

  async deletePhoto(photoId: string): Promise<void> {
    invalidateCacheStartsWith('photos_list_');

    const apiRes = await tryApiFetch<{ success: boolean }>(`/api/photos/${photoId}`, {
      method: 'DELETE',
    });
    if (apiRes.ok && apiRes.data?.success) return;

    try {
      await deleteDoc(doc(db, 'photos', photoId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `photos/${photoId}`);
    }
  },

  async migrateAllBase64ToCloudinary(): Promise<MigrationResult> {
    if (apiBackendStatus !== 'unavailable') {
      try {
        const response = await fetch('/api/migrate-to-cloudinary', { method: 'POST' });
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          apiBackendStatus = 'available';
          const result = (await response.json()) as MigrationResult;
          if (result.ok) {
            for (const key of Object.keys(memoryCache)) {
              delete memoryCache[key];
            }
          }
          return result;
        }
        apiBackendStatus = 'unavailable';
      } catch {
        // Fallback to direct Firestore client migration
      }
    }

    let scanned = 0;
    let migrated = 0;
    let alreadyUrls = 0;
    let failed = 0;

    const collectionsToMigrate: Array<{
      name: 'classes' | 'profiles' | 'photos';
      folderFor: (docId: string, data: any) => string;
    }> = [
      { name: 'classes', folderFor: (docId) => `dd_university_chemistry/covers/${docId}` },
      { name: 'profiles', folderFor: () => 'dd_university_chemistry/avatars' },
      { name: 'photos', folderFor: (_docId, data) => `dd_university_chemistry/students/${data.studentId || 'gallery'}` },
    ];

    try {
      for (const col of collectionsToMigrate) {
        const snapshot = await getDocs(collection(db, col.name));
        for (const docSnap of snapshot.docs) {
          const data = docSnap.data();
          const imageUrl = data?.imageUrl;
          if (!imageUrl || typeof imageUrl !== 'string') continue;

          scanned++;
          if (!imageUrl.startsWith('data:image/')) {
            alreadyUrls++;
            continue;
          }

          try {
            const url = await uploadImageToCloudinary(imageUrl, col.folderFor(docSnap.id, data));
            await setDoc(doc(db, col.name, docSnap.id), { imageUrl: url }, { merge: true });
            migrated++;
          } catch (itemErr: any) {
            const msg = String(itemErr?.message || itemErr || '');
            if (msg.includes('Quota limit exceeded') || msg.includes('Quota exceeded')) {
              throw itemErr;
            }
            failed++;
          }
        }
      }

      for (const key of Object.keys(memoryCache)) {
        delete memoryCache[key];
      }

      return {
        ok: true,
        quotaExceeded: false,
        scanned,
        migrated,
        alreadyUrls,
        failed,
        message:
          migrated > 0
            ? `Successfully migrated ${migrated} photo(s) from Firestore to Cloudinary.`
            : `All ${alreadyUrls} photo(s) in Firestore are already using URLs (0 base64 images remaining).`,
      };
    } catch (error: any) {
      const msg = String(error?.message || error || '');
      const quotaExceeded = msg.includes('Quota limit exceeded') || msg.includes('Quota exceeded');
      return {
        ok: false,
        quotaExceeded,
        scanned,
        migrated,
        alreadyUrls,
        failed,
        message: quotaExceeded
          ? 'Firestore daily read quota is currently exceeded. Please try migrating again after the daily quota resets tomorrow.'
          : msg || 'Migration failed.',
      };
    }
  },
};
