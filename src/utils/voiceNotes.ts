/**
 * Elder voice memory notes — record up to 60 seconds on-device, store in IndexedDB.
 *
 * Audio never leaves the phone: blobs live in IndexedDB keyed by recipe ID, never in
 * localStorage and never uploaded. JSON backups carry recipe text only.
 */

export const VOICE_DB_NAME = 'hearthbox_voice_notes_v1';
export const VOICE_STORE_NAME = 'voice_notes';
export const VOICE_MAX_SECONDS = 60;
export const VOICE_MAX_NOTES_PER_RECIPE = 6;
export const VOICE_MAX_BYTES = 8 * 1024 * 1024;

export interface VoiceNoteRecord {
  id: string;
  recipeId: string;
  prompt: string;
  author: string;
  blob: Blob;
  mimeType: string;
  durationMs: number;
  createdAt: string;
}

export interface VoiceNoteStore {
  list(recipeId: string): Promise<VoiceNoteRecord[]>;
  /** Every voice note on this device (used by the optional ZIP backup). */
  listAll(): Promise<VoiceNoteRecord[]>;
  put(note: VoiceNoteRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

export type RecorderSupport =
  | { ok: true }
  | { ok: false; reason: string };

/** Detect whether this browser can record audio at all (secure context + MediaRecorder + mic API). */
export function checkRecorderSupport(env: {
  isSecureContext?: boolean;
  hasMediaRecorder?: boolean;
  hasGetUserMedia?: boolean;
}): RecorderSupport {
  if (env.isSecureContext === false) {
    return { ok: false, reason: 'Voice notes need a secure (https) connection. You can still type the memory.' };
  }
  if (!env.hasMediaRecorder || !env.hasGetUserMedia) {
    return {
      ok: false,
      reason: 'This browser cannot record audio. Open HearthBox in an up-to-date Pi Browser or phone browser, or type the memory instead.',
    };
  }
  return { ok: true };
}

export function detectRecorderSupport(): RecorderSupport {
  if (typeof window === 'undefined') return { ok: false, reason: 'Recording is only available in the browser.' };
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return checkRecorderSupport({
    isSecureContext: window.isSecureContext,
    hasMediaRecorder: typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder !== 'undefined',
    hasGetUserMedia: Boolean(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function'),
  });
}

/** Turn getUserMedia / recorder failures into plain-English guidance. */
export function describeRecordingError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Microphone access was blocked. Allow the microphone for HearthBox in your browser settings, then tap Record again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found on this device. You can still type the memory.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone is busy in another app. Close it and try again.';
  }
  return 'Recording could not start. Try again, or type the memory instead.';
}

export function pickRecorderMimeType(isSupported: (type: string) => boolean): string | undefined {
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']) {
    try {
      if (isSupported(type)) return type;
    } catch {
      // ignore
    }
  }
  return undefined;
}

export function formatVoiceDuration(ms: number): string {
  const total = Math.max(0, Math.min(VOICE_MAX_SECONDS, Math.round((ms || 0) / 1000)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + String(s).padStart(2, '0');
}

export function voiceFileExtension(mimeType: string): string {
  const t = (mimeType || '').toLowerCase();
  if (t.includes('mp4') || t.includes('aac') || t.includes('m4a')) return 'm4a';
  if (t.includes('ogg')) return 'ogg';
  if (t.includes('wav')) return 'wav';
  return 'webm';
}

export type VoiceNoteValidation = { ok: true } | { ok: false; reason: string };

export function validateVoiceNote(
  note: { blob: Blob | null; durationMs: number },
  existingCount: number
): VoiceNoteValidation {
  if (!note.blob || note.blob.size <= 0) return { ok: false, reason: 'Nothing was recorded. Tap Record and speak for a few seconds.' };
  if (note.blob.size > VOICE_MAX_BYTES) return { ok: false, reason: 'That recording is too large to save on this device.' };
  if (!Number.isFinite(note.durationMs) || note.durationMs < 500) {
    return { ok: false, reason: 'That recording was too short. Hold on and speak for at least a second.' };
  }
  if (existingCount >= VOICE_MAX_NOTES_PER_RECIPE) {
    return { ok: false, reason: 'This recipe already has ' + VOICE_MAX_NOTES_PER_RECIPE + ' voice notes. Delete one to add another.' };
  }
  return { ok: true };
}

export function createMemoryVoiceStore(seed: VoiceNoteRecord[] = []): VoiceNoteStore {
  const map = new Map<string, VoiceNoteRecord>(seed.map((n) => [n.id, n]));
  return {
    async list(recipeId) {
      return [...map.values()]
        .filter((n) => n.recipeId === recipeId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async listAll() {
      return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async put(note) {
      map.set(note.id, note);
    },
    async remove(id) {
      map.delete(id);
    },
  };
}

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(VOICE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VOICE_STORE_NAME)) {
        const store = db.createObjectStore(VOICE_STORE_NAME, { keyPath: 'id' });
        store.createIndex('recipeId', 'recipeId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function createIndexedDbVoiceStore(): VoiceNoteStore {
  return {
    async list(recipeId) {
      const db = await openVoiceDb();
      try {
        const tx = db.transaction(VOICE_STORE_NAME, 'readonly');
        const all = (await request(tx.objectStore(VOICE_STORE_NAME).getAll())) as VoiceNoteRecord[];
        return all.filter((n) => n.recipeId === recipeId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      } finally {
        db.close();
      }
    },
    async listAll() {
      const db = await openVoiceDb();
      try {
        const tx = db.transaction(VOICE_STORE_NAME, 'readonly');
        const all = (await request(tx.objectStore(VOICE_STORE_NAME).getAll())) as VoiceNoteRecord[];
        return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      } finally {
        db.close();
      }
    },
    async put(note) {
      const db = await openVoiceDb();
      try {
        const tx = db.transaction(VOICE_STORE_NAME, 'readwrite');
        await request(tx.objectStore(VOICE_STORE_NAME).put(note));
      } finally {
        db.close();
      }
    },
    async remove(id) {
      const db = await openVoiceDb();
      try {
        const tx = db.transaction(VOICE_STORE_NAME, 'readwrite');
        await request(tx.objectStore(VOICE_STORE_NAME).delete(id));
      } finally {
        db.close();
      }
    },
  };
}

let defaultStore: VoiceNoteStore | null = null;
const memoryFallback = createMemoryVoiceStore();

export function getVoiceStore(): VoiceNoteStore {
  if (!defaultStore) defaultStore = typeof indexedDB === 'undefined' ? memoryFallback : createIndexedDbVoiceStore();
  return defaultStore;
}

export function setVoiceStoreForTests(store: VoiceNoteStore | null): void {
  defaultStore = store;
}

const listeners = new Set<(recipeId: string) => void>();

export function notifyVoiceNotesChanged(recipeId: string): void {
  for (const l of listeners) l(recipeId);
}

export function onVoiceNotesChanged(listener: (recipeId: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function newVoiceNoteId(): string {
  return 'vn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

export async function saveVoiceNote(
  input: { recipeId: string; prompt: string; author: string; blob: Blob; durationMs: number },
  store: VoiceNoteStore = getVoiceStore()
): Promise<{ ok: true; note: VoiceNoteRecord } | { ok: false; reason: string }> {
  let existing: VoiceNoteRecord[];
  try {
    existing = await store.list(input.recipeId);
  } catch {
    return { ok: false, reason: 'Could not check the voice notes saved on this device. Try again, or type the memory instead.' };
  }
  const check = validateVoiceNote({ blob: input.blob, durationMs: input.durationMs }, existing.length);
  if (!check.ok) return check;
  const note: VoiceNoteRecord = {
    id: newVoiceNoteId(),
    recipeId: input.recipeId,
    prompt: (input.prompt || '').slice(0, 200),
    author: (input.author || '').trim().slice(0, 80) || 'Family storyteller',
    blob: input.blob,
    mimeType: input.blob.type || 'audio/webm',
    durationMs: Math.min(Math.round(input.durationMs), VOICE_MAX_SECONDS * 1000 + 1500),
    createdAt: new Date().toISOString(),
  };
  try {
    await store.put(note);
  } catch {
    return { ok: false, reason: 'Could not save the voice note on this device. Free up storage and try again.' };
  }
  notifyVoiceNotesChanged(input.recipeId);
  return { ok: true, note };
}

export async function deleteVoiceNote(note: Pick<VoiceNoteRecord, 'id' | 'recipeId'>, store: VoiceNoteStore = getVoiceStore()): Promise<void> {
  await store.remove(note.id);
  notifyVoiceNotesChanged(note.recipeId);
}

export const DEVICE_LOCAL_MEDIA_NOTICE =
  'Handwritten photos and voice notes are stored only on this device. This JSON backup holds recipe text, memories, and boxes — not photos or voice recordings.';
