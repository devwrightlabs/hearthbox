/**
 * Handwritten recipe photo cards — validation, resize math, and IndexedDB persistence.
 *
 * Photos are stored as compressed Blobs in IndexedDB keyed by recipe ID, never in
 * localStorage, so a stack of phone photos cannot blow the ~5 MB localStorage quota.
 */

export const PHOTO_DB_NAME = 'hearthbox_photo_cards_v1';
export const PHOTO_STORE_NAME = 'recipe_photos';
export const PHOTO_MAX_EDGE = 1200;
export const PHOTO_MAX_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB raw phone photo cap
export const PHOTO_JPEG_QUALITY = 0.82;
export const PHOTO_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const;
export const PHOTO_ACCEPT_ATTR = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

export interface RecipePhotoRecord {
  recipeId: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  updatedAt: string;
}

export type PhotoValidation = { ok: true } | { ok: false; reason: string };

const EXT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

/** Resolve a usable image MIME type, falling back to the file extension (some phones send an empty type). */
export function resolveImageType(file: { type?: string; name?: string }): string {
  const type = (file.type || '').toLowerCase().trim();
  if (type === 'image/jpg') return 'image/jpeg';
  if (type) return type;
  const ext = (file.name || '').toLowerCase().split('.').pop() || '';
  return EXT_TYPES[ext] || '';
}

export function validatePhotoFile(file: { type?: string; name?: string; size: number } | null | undefined): PhotoValidation {
  if (!file) return { ok: false, reason: 'Choose a photo of the handwritten recipe card first.' };
  const type = resolveImageType(file);
  if (!(PHOTO_ACCEPTED_TYPES as readonly string[]).includes(type)) {
    return { ok: false, reason: 'Use a JPG, PNG, WebP, or HEIC photo of the recipe card.' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: 'That photo looks empty. Try taking it again.' };
  }
  if (file.size > PHOTO_MAX_INPUT_BYTES) {
    return { ok: false, reason: 'That photo is over 25 MB. Choose a smaller photo.' };
  }
  return { ok: true };
}

/** Scale dimensions so the longest edge is at most maxEdge; never upscale. */
export function fitWithinMaxEdge(
  width: number,
  height: number,
  maxEdge: number = PHOTO_MAX_EDGE
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width || 0));
  const h = Math.max(1, Math.round(height || 0));
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export function formatPhotoSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

type CanvasLike = {
  width: number;
  height: number;
  getContext: (id: '2d') => { drawImage: (...args: unknown[]) => void; fillRect?: (...args: unknown[]) => void; fillStyle?: unknown } | null;
  toBlob?: (cb: (b: Blob | null) => void, type?: string, quality?: number) => void;
};

export interface CompressDeps {
  decode?: (file: Blob) => Promise<{ width: number; height: number; source: unknown; close?: () => void }>;
  createCanvas?: (w: number, h: number) => CanvasLike;
}

async function defaultDecode(file: Blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
    } catch {
      // fall through to <img> decoding
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = url;
    });
    return { width: img.naturalWidth, height: img.naturalHeight, source: img };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(canvas: CanvasLike, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') return resolve(null);
    canvas.toBlob((b) => resolve(b), type, quality);
  });
}

/**
 * Resize to max 1200px on the longest edge and re-encode as JPEG (WebP when the
 * browser can encode it and the source had transparency is not needed — recipe
 * cards are photos). Falls back to the original file if it is already small and
 * decoding fails (e.g. HEIC on a browser that cannot decode it but can display it).
 */
export async function compressRecipePhoto(
  file: Blob & { type?: string; name?: string },
  deps: CompressDeps = {}
): Promise<{ blob: Blob; mimeType: string; width: number; height: number }> {
  const decode = deps.decode ?? defaultDecode;
  let decoded: { width: number; height: number; source: unknown; close?: () => void };
  try {
    decoded = await decode(file);
  } catch {
    const type = resolveImageType(file);
    if (type === 'image/jpeg' || type === 'image/png' || type === 'image/webp') {
      return { blob: file, mimeType: type, width: 0, height: 0 };
    }
    throw new Error('Could not read that photo. Try a JPG or PNG instead.');
  }
  try {
    const target = fitWithinMaxEdge(decoded.width, decoded.height);
    const createCanvas =
      deps.createCanvas ??
      ((w: number, h: number) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        return c as unknown as CanvasLike;
      });
    const canvas = createCanvas(target.width, target.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    // Flatten transparency onto white so PNG screenshots stay readable as JPEG.
    if (ctx.fillRect) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.drawImage(decoded.source, 0, 0, target.width, target.height);
    let out = await canvasToBlob(canvas, 'image/webp', PHOTO_JPEG_QUALITY);
    if (!out || out.type !== 'image/webp') {
      out = await canvasToBlob(canvas, 'image/jpeg', PHOTO_JPEG_QUALITY);
    }
    if (!out) throw new Error('Could not compress that photo.');
    // Keep the original when re-encoding made it bigger and no resize was needed.
    if (out.size >= file.size && target.width === decoded.width && target.height === decoded.height && file.type !== 'image/heic') {
      return { blob: file, mimeType: file.type || out.type, width: decoded.width, height: decoded.height };
    }
    return { blob: out, mimeType: out.type || 'image/jpeg', width: target.width, height: target.height };
  } finally {
    decoded.close?.();
  }
}

// ─── Persistence ────────────────────────────────────────────────────────────

export interface PhotoStore {
  get(recipeId: string): Promise<RecipePhotoRecord | null>;
  put(record: RecipePhotoRecord): Promise<void>;
  delete(recipeId: string): Promise<void>;
  listIds(): Promise<string[]>;
}

export function createMemoryPhotoStore(seed: RecipePhotoRecord[] = []): PhotoStore {
  const map = new Map<string, RecipePhotoRecord>();
  for (const r of seed) map.set(r.recipeId, r);
  return {
    async get(id) {
      return map.get(id) ?? null;
    },
    async put(record) {
      if (!record.recipeId) throw new Error('recipeId required');
      map.set(record.recipeId, record);
    },
    async delete(id) {
      map.delete(id);
    },
    async listIds() {
      return Array.from(map.keys());
    },
  };
}

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(PHOTO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE_NAME)) {
        db.createObjectStore(PHOTO_STORE_NAME, { keyPath: 'recipeId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(PHOTO_STORE_NAME, mode);
    const req = run(t.objectStore(PHOTO_STORE_NAME));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function createIndexedDbPhotoStore(): PhotoStore {
  return {
    async get(recipeId) {
      const db = await openPhotoDb();
      try {
        const row = await tx<RecipePhotoRecord | undefined>(db, 'readonly', (s) => s.get(recipeId) as IDBRequest<RecipePhotoRecord | undefined>);
        return row ?? null;
      } finally {
        db.close();
      }
    },
    async put(record) {
      if (!record.recipeId) throw new Error('recipeId required');
      const db = await openPhotoDb();
      try {
        await tx(db, 'readwrite', (s) => s.put(record));
      } finally {
        db.close();
      }
    },
    async delete(recipeId) {
      const db = await openPhotoDb();
      try {
        await tx(db, 'readwrite', (s) => s.delete(recipeId));
      } finally {
        db.close();
      }
    },
    async listIds() {
      const db = await openPhotoDb();
      try {
        const keys = await tx<IDBValidKey[]>(db, 'readonly', (s) => s.getAllKeys());
        return keys.map(String);
      } finally {
        db.close();
      }
    },
  };
}

let defaultStore: PhotoStore | null = null;
const memoryFallback = createMemoryPhotoStore();

export function getPhotoStore(): PhotoStore {
  if (defaultStore) return defaultStore;
  defaultStore = typeof indexedDB === 'undefined' ? memoryFallback : createIndexedDbPhotoStore();
  return defaultStore;
}

/** Test hook. */
export function setPhotoStoreForTests(store: PhotoStore | null): void {
  defaultStore = store;
}

const PHOTO_EVENT = 'hearthbox:recipe-photo-changed';

function notifyPhotoChanged(recipeId: string) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(PHOTO_EVENT, { detail: { recipeId } }));
}

export function onRecipePhotoChanged(listener: (recipeId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => listener(((e as CustomEvent).detail?.recipeId as string) ?? '');
  window.addEventListener(PHOTO_EVENT, handler);
  return () => window.removeEventListener(PHOTO_EVENT, handler);
}

export async function loadRecipePhoto(recipeId: string, store: PhotoStore = getPhotoStore()): Promise<RecipePhotoRecord | null> {
  if (!recipeId) return null;
  try {
    return await store.get(recipeId);
  } catch {
    return null;
  }
}

export async function saveRecipePhotoFile(
  recipeId: string,
  file: (Blob & { type?: string; name?: string; size: number }) | null | undefined,
  opts: { store?: PhotoStore; compress?: typeof compressRecipePhoto } = {}
): Promise<RecipePhotoRecord> {
  if (!recipeId) throw new Error('Recipe is missing.');
  const check = validatePhotoFile(file);
  if (!check.ok) throw new Error(check.reason);
  const compressed = await (opts.compress ?? compressRecipePhoto)(file as Blob & { type?: string; name?: string });
  const record: RecipePhotoRecord = {
    recipeId,
    blob: compressed.blob,
    mimeType: compressed.mimeType,
    width: compressed.width,
    height: compressed.height,
    byteSize: compressed.blob.size,
    updatedAt: new Date().toISOString(),
  };
  await (opts.store ?? getPhotoStore()).put(record);
  notifyPhotoChanged(recipeId);
  return record;
}

export async function removeRecipePhoto(recipeId: string, store: PhotoStore = getPhotoStore()): Promise<void> {
  await store.delete(recipeId);
  notifyPhotoChanged(recipeId);
}
