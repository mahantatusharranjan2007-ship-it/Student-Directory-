import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, getDoc, doc, setDoc, deleteDoc, query, where } from 'firebase/firestore/lite';
import { readFileSync } from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const firebaseConfig = JSON.parse(readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));

const app = express();
const PORT = 3000;

// Initialize Firebase (lite uses stateless REST instead of persistent gRPC Listen streams)
const appInstance = initializeApp(firebaseConfig);
const db = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);

app.use(express.json({ limit: '50mb' }));

// API Routes
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const CACHE_TTL = 15 * 60 * 1000; // 15 minutes to minimize Firestore daily read units
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes cooldown after hitting quota limit
const memoryCache: { [key: string]: CacheEntry<any> } = {};
let quotaCooldownUntil = 0;

function isQuotaExceededError(error: any): boolean {
  const code = error?.code || '';
  const message = String(error?.message || error || '');
  return (
    code === 'resource-exhausted' ||
    message.includes('Quota limit exceeded') ||
    message.includes('Quota exceeded') ||
    message.includes('RESOURCE_EXHAUSTED')
  );
}

function handleFirestoreReadError(route: string, error: any): void {
  if (isQuotaExceededError(error)) {
    if (Date.now() >= quotaCooldownUntil) {
      console.warn(`Firestore daily quota exceeded on ${route}. Serving cached/fallback data for 10 minutes.`);
    }
    quotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
  } else {
    console.warn(`Firestore read failed in ${route} (using fallback):`, error?.message || error);
  }
}

function isFirestoreReadPaused(): boolean {
  return Date.now() < quotaCooldownUntil;
}

function getCached<T>(key: string): T | null {
  const entry = memoryCache[key];
  if (entry && (Date.now() - entry.timestamp) < CACHE_TTL) {
    return entry.data;
  }
  return null;
}

function getStaleCached<T>(key: string): T | null {
  const entry = memoryCache[key];
  return entry ? entry.data : null;
}

function setCached<T>(key: string, data: T): void {
  memoryCache[key] = {
    data,
    timestamp: Date.now()
  };
}

function invalidateCacheStartsWith(prefix: string): void {
  for (const key of Object.keys(memoryCache)) {
    if (key.startsWith(prefix)) {
      delete memoryCache[key];
    }
  }
}

// Global settings
app.get('/api/settings', async (req, res) => {
  const defaultSettings = { isEditingDisabled: false, introVideoUrl: '' };
  const cacheKey = 'settings_global';
  const cached = getCached<any>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any>(cacheKey) || defaultSettings);
  }
  try {
    const docSnap = await getDoc(doc(db, 'settings', 'global'));
    const data = docSnap.exists() ? { ...defaultSettings, ...docSnap.data() } : defaultSettings;
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/settings', error);
    res.json(getStaleCached<any>(cacheKey) || defaultSettings);
  }
});

app.post('/api/settings', async (req, res) => {
  try {
    const cacheKey = 'settings_global';
    const existing = getStaleCached<any>(cacheKey) || { isEditingDisabled: false, introVideoUrl: '' };
    const patch: Record<string, any> = {};
    if (typeof req.body?.isEditingDisabled === 'boolean') {
      patch.isEditingDisabled = req.body.isEditingDisabled;
    }
    if (typeof req.body?.introVideoUrl === 'string') {
      patch.introVideoUrl = req.body.introVideoUrl.trim();
    }
    const data = { ...existing, ...patch };
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    console.error("Error in POST /api/settings:", error);
    res.status(500).json({ error: "Failed to update settings cache" });
  }
});

app.get('/api/classes', async (req, res) => {
  const fallback = [
    { id: '2024', year: 2024, title: 'Class of 2024-27', createdAt: Date.now() },
    { id: '2025', year: 2025, title: 'Class of 2025', createdAt: Date.now() }
  ];
  const cacheKey = 'classes_list';
  const cached = getCached<any[]>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any[]>(cacheKey) || fallback);
  }
  try {
    const snapshot = await getDocs(collection(db, 'classes'));
    let data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    data.sort((a: any, b: any) => (Number(b.year) || 0) - (Number(a.year) || 0));
    if (data.length === 0) {
      data = fallback;
    }
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/classes', error);
    res.json(getStaleCached<any[]>(cacheKey) || fallback);
  }
});

app.get('/api/classes/:year', async (req, res) => {
  const { year } = req.params;
  const yearNum = parseInt(year);
  const defaultInfo = {
    year: isNaN(yearNum) ? 2024 : yearNum,
    title: yearNum === 2024 ? 'Class of 2024-27' : `Class of ${year}`
  };
  const cacheKey = `class_${year}`;
  const cached = getCached<any>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any>(cacheKey) || defaultInfo);
  }
  try {
    const docSnap = await getDoc(doc(db, 'classes', year));
    const data = docSnap.exists() ? docSnap.data() : defaultInfo;
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/classes/:year', error);
    res.json(getStaleCached<any>(cacheKey) || defaultInfo);
  }
});

app.post('/api/classes', async (req, res) => {
  try {
    const { year, ...data } = req.body;
    const cacheKey = `class_${year}`;
    const fullPayload = { year, ...data };
    setCached(cacheKey, fullPayload);
    invalidateCacheStartsWith('classes_list');

    try {
      await setDoc(doc(db, 'classes', String(year)), fullPayload);
    } catch (dbErr) {
      console.warn("Firestore write skipped/failed for class create:", dbErr);
    }
    res.json(fullPayload);
  } catch (error) {
    console.error("Error in POST /api/classes:", error);
    res.status(500).json({ error: "Failed to create class" });
  }
});

app.put('/api/classes/:year', async (req, res) => {
  try {
    const { year } = req.params;
    const cacheKey = `class_${year}`;
    const stale = getStaleCached<any>(cacheKey);
    let mergedPayload = stale ? { ...stale, ...req.body } : { year: parseInt(year), ...req.body };

    try {
      if (!isFirestoreReadPaused()) {
        const existingDataDocSnap = await getDoc(doc(db, 'classes', year));
        if (existingDataDocSnap.exists()) {
          mergedPayload = { ...existingDataDocSnap.data(), ...req.body };
        }
      }
      await setDoc(doc(db, 'classes', year), req.body, { merge: true });
    } catch (dbErr) {
      console.warn("Firestore write skipped/failed for class update:", dbErr);
    }

    setCached(cacheKey, mergedPayload);
    invalidateCacheStartsWith('classes_list');
    res.json(mergedPayload);
  } catch (error) {
    console.error("Error in PUT /api/classes/:year:", error);
    res.status(500).json({ error: "Failed to update class" });
  }
});

app.get('/api/profiles', async (req, res) => {
  const { graduationYear } = req.query;
  const cacheKey = `profiles_list_${graduationYear || 'all'}`;
  const cached = getCached<any[]>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any[]>(cacheKey) || []);
  }
  try {
    let q = query(collection(db, 'profiles'));
    if (graduationYear) {
      q = query(q, where('graduationYear', '==', Number(graduationYear)));
    }
    const snapshot = await getDocs(q);
    const data = snapshot.docs.map(doc => doc.data());
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/profiles', error);
    res.json(getStaleCached<any[]>(cacheKey) || []);
  }
});

app.get('/api/profiles/:id', async (req, res) => {
  const { id } = req.params;
  const cacheKey = `profile_${id}`;
  const cached = getCached<any>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any>(cacheKey));
  }
  try {
    const snapshot = await getDoc(doc(db, 'profiles', id));
    const data = snapshot.exists() ? snapshot.data() : null;
    if (data) {
      setCached(cacheKey, data);
    }
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/profiles/:id', error);
    res.json(getStaleCached<any>(cacheKey));
  }
});

app.post('/api/profiles', async (req, res) => {
  try {
    const data = req.body;
    const id = String(data.id);
    const cacheKey = `profile_${id}`;

    setCached(cacheKey, data);
    invalidateCacheStartsWith('profiles_list_');

    try {
      await setDoc(doc(db, 'profiles', id), data, { merge: true });
    } catch (dbErr) {
      console.warn("Firestore write skipped/failed for profile:", dbErr);
    }
    res.json(data);
  } catch (error) {
    console.error("Error in POST /api/profiles:", error);
    res.status(500).json({ error: "Failed to save profile" });
  }
});

app.get('/api/photos', async (req, res) => {
  const { studentId } = req.query;
  const cacheKey = `photos_list_${studentId || 'all'}`;
  const cached = getCached<any[]>(cacheKey);
  if (cached !== null) {
    return res.json(cached);
  }
  if (isFirestoreReadPaused()) {
    return res.json(getStaleCached<any[]>(cacheKey) || []);
  }
  try {
    let q = query(collection(db, 'photos'));
    if (studentId) {
      q = query(q, where('studentId', '==', Number(studentId)));
    }
    const snapshot = await getDocs(q);
    const data = snapshot.docs.map(doc => doc.data());
    // Sort in memory to avoid needing composite Firestore index
    data.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
    setCached(cacheKey, data);
    res.json(data);
  } catch (error) {
    handleFirestoreReadError('GET /api/photos', error);
    res.json(getStaleCached<any[]>(cacheKey) || []);
  }
});

app.post('/api/photos', async (req, res) => {
  try {
    const data = req.body;
    invalidateCacheStartsWith('photos_list_');
    try {
      await setDoc(doc(db, 'photos', data.id), data);
    } catch (dbErr) {
      console.warn("Firestore photo write failed/skipped:", dbErr);
    }
    res.json(data);
  } catch (error) {
    console.error("Error in POST /api/photos:", error);
    res.status(500).json({ error: "Failed to upload photo" });
  }
});

app.delete('/api/photos/:id', async (req, res) => {
  try {
    invalidateCacheStartsWith('photos_list_');
    try {
      await deleteDoc(doc(db, 'photos', req.params.id));
    } catch (dbErr) {
      console.warn("Firestore photo delete failed/skipped:", dbErr);
    }
    res.json({ success: true });
  } catch (error) {
    console.error("Error in DELETE /api/photos/:id:", error);
    res.status(500).json({ success: false, error: "Failed to delete photo" });
  }
});

function getCloudinaryConfig() {
  let cloudName = (process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  let apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  let apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  const uploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || process.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

  if (process.env.CLOUDINARY_URL) {
    try {
      const parsed = new URL(process.env.CLOUDINARY_URL.trim());
      if (parsed.protocol === 'cloudinary:') {
        if (!cloudName && parsed.hostname) cloudName = parsed.hostname.trim();
        if (!apiKey && parsed.username) apiKey = decodeURIComponent(parsed.username).trim();
        if (!apiSecret && parsed.password) apiSecret = decodeURIComponent(parsed.password).trim();
      }
    } catch {
      console.warn('Invalid CLOUDINARY_URL format.');
    }
  }

  return { cloudName, apiKey, apiSecret, uploadPreset };
}

async function uploadToCloudinaryServer(
  file: string,
  folder: string = 'dd_university_chemistry'
): Promise<{ url: string; publicId: string }> {
  const { cloudName, apiKey, apiSecret, uploadPreset } = getCloudinaryConfig();

  if (!cloudName) {
    throw Object.assign(
      new Error('Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME (and API key/secret or upload preset).'),
      { status: 503 }
    );
  }

  const formParams = new URLSearchParams();
  formParams.append('file', file);

  if (apiKey && apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signatureBase = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

    formParams.append('folder', folder);
    formParams.append('timestamp', String(timestamp));
    formParams.append('api_key', apiKey);
    formParams.append('signature', signature);
  } else if (uploadPreset) {
    formParams.append('upload_preset', uploadPreset);
    formParams.append('folder', folder);
  } else {
    throw Object.assign(
      new Error('Cloudinary credentials missing. Set CLOUDINARY_API_KEY & CLOUDINARY_API_SECRET (or CLOUDINARY_UPLOAD_PRESET).'),
      { status: 503 }
    );
  }

  const uploadResp = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formParams.toString(),
  });

  const result = await uploadResp.json();
  if (!uploadResp.ok || !result?.secure_url) {
    throw Object.assign(
      new Error(result?.error?.message || 'Cloudinary upload failed.'),
      { status: uploadResp.status || 500 }
    );
  }

  return { url: result.secure_url, publicId: result.public_id };
}

// Generate short-lived signature for direct browser uploads to Cloudinary (used for large videos)
app.post('/api/cloudinary/sign', (req, res) => {
  const { cloudName, apiKey, apiSecret, uploadPreset } = getCloudinaryConfig();
  const folder = typeof req.body?.folder === 'string' && req.body.folder.trim()
    ? req.body.folder.trim()
    : 'dd_university_chemistry/intro';

  if (!cloudName) {
    return res.status(503).json({
      error: 'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME (and API key/secret or upload preset).',
    });
  }

  if (apiKey && apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const signatureBase = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');
    return res.json({ mode: 'signed', cloudName, apiKey, timestamp, folder, signature });
  }

  if (uploadPreset) {
    return res.json({ mode: 'unsigned', cloudName, uploadPreset, folder });
  }

  return res.status(503).json({
    error: 'Cloudinary credentials missing. Set CLOUDINARY_API_KEY & CLOUDINARY_API_SECRET (or CLOUDINARY_UPLOAD_PRESET).',
  });
});

// Cloudinary upload proxy route (keeps API secret off client)
app.post('/api/cloudinary/upload', async (req, res) => {
  try {
    const { file, folder = 'dd_university_chemistry' } = req.body || {};
    if (!file || typeof file !== 'string') {
      return res.status(400).json({ error: 'Missing image file payload.' });
    }
    const uploaded = await uploadToCloudinaryServer(file, folder);
    res.json(uploaded);
  } catch (error: any) {
    console.error('Error in POST /api/cloudinary/upload:', error);
    res.status(error?.status || 500).json({ error: error?.message || 'Failed to upload image to Cloudinary.' });
  }
});

// Migrate all existing base64 images stored in Firestore to Cloudinary URLs
app.post('/api/migrate-to-cloudinary', async (req, res) => {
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
          const uploaded = await uploadToCloudinaryServer(imageUrl, col.folderFor(docSnap.id, data));
          await setDoc(doc(db, col.name, docSnap.id), { imageUrl: uploaded.url }, { merge: true });
          migrated++;
        } catch (itemErr: any) {
          if (isQuotaExceededError(itemErr)) {
            throw itemErr;
          }
          failed++;
          console.warn(`Failed migrating ${col.name}/${docSnap.id}:`, itemErr?.message || itemErr);
        }
      }
    }

    // Clear caches so fresh Cloudinary URLs are served immediately
    for (const key of Object.keys(memoryCache)) {
      delete memoryCache[key];
    }

    res.json({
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
    });
  } catch (error: any) {
    if (isQuotaExceededError(error)) {
      quotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
      return res.status(429).json({
        ok: false,
        quotaExceeded: true,
        scanned,
        migrated,
        alreadyUrls,
        failed,
        message:
          'Firestore daily read quota is currently exceeded. Please click "Migrate to Cloudinary" again after the daily quota resets tomorrow.',
      });
    }

    console.error('Error in POST /api/migrate-to-cloudinary:', error);
    res.status(500).json({
      ok: false,
      quotaExceeded: false,
      scanned,
      migrated,
      alreadyUrls,
      failed,
      message: error?.message || 'Migration failed.',
    });
  }
});

// Vite middleware
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(process.cwd(), 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
