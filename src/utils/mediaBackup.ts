/**
 * Optional ZIP backup that includes handwritten photos and elder voice notes.
 *
 * Everything stays on the phone: the ZIP is built in the browser and restored from a
 * file the user picks. Restore is additive and safe — it never deletes or overwrites
 * recipes, photos, or voice notes already on this device, and it never imports paid
 * unlocks from a file.
 */

import type { HearthBoxState } from '../data/seedArchive';
import { getPhotoStore, type PhotoStore, type RecipePhotoRecord } from './recipePhotoCards';
import { getVoiceStore, voiceFileExtension, type VoiceNoteRecord, type VoiceNoteStore } from './voiceNotes';
import {
  buildZip,
  indexZip,
  readIndexedZipEntry,
  blobByteSource,
  indexZipFromSource,
  readSourceZipEntry,
  ZipReadCancelled,
  type ZipByteSource,
  type ZipEntryIndex,
} from './zip';
import { saveArchiveState } from './archiveStore';

export const ZIP_BACKUP_MAX_FILE_BYTES = 150 * 1024 * 1024;
export const ZIP_BACKUP_MAX_ENTRIES = 2000;
export const ZIP_BACKUP_MAX_ENTRY_BYTES = 25 * 1024 * 1024;
export const ZIP_BACKUP_MAX_TOTAL_BYTES = 150 * 1024 * 1024;
/** Phones restore the same backups the app can create, up to 150 MB, by reading one ZIP entry at a time. */
export const ZIP_BACKUP_PHONE_MAX_FILE_BYTES = ZIP_BACKUP_MAX_FILE_BYTES;
export const ZIP_BACKUP_FORMAT = 'hearthbox-media-backup';

const MANIFEST = 'manifest.json';
const ARCHIVE = 'archive.json';

export interface MediaBackupManifest {
  app: 'HearthBox';
  format: typeof ZIP_BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  photos: Array<{ recipeId: string; path: string; mimeType: string; width: number; height: number; byteSize: number; updatedAt: string }>;
  voiceNotes: Array<{ id: string; recipeId: string; path: string; prompt: string; author: string; mimeType: string; durationMs: number; createdAt: string }>;
}

export interface BackupStores {
  photos: PhotoStore;
  voice: VoiceNoteStore;
}

function defaultStores(): BackupStores {
  return { photos: getPhotoStore(), voice: getVoiceStore() };
}

function safeSegment(id: string): string {
  return (id || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

function photoExtension(mimeType: string): string {
  const t = (mimeType || '').toLowerCase();
  if (t.includes('png')) return 'png';
  if (t.includes('webp')) return 'webp';
  if (t.includes('heic')) return 'heic';
  if (t.includes('heif')) return 'heif';
  return 'jpg';
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

export type ZipBackupResult =
  | { ok: true; blob: Blob; photoCount: number; voiceCount: number; bytes: number }
  | { ok: false; reason: string };

export interface DeviceHints {
  userAgent?: string;
  coarsePointer?: boolean;
  width?: number;
}

export function isPhoneLikeDevice(hints: DeviceHints): boolean {
  const ua = hints.userAgent || '';
  if (/Android|iPhone|iPod|Mobile/i.test(ua)) return true;
  if (/iPad/i.test(ua)) return true;
  // iPadOS reports itself as a Mac but has a touch screen.
  if (/Macintosh/i.test(ua) && hints.coarsePointer) return true;
  return Boolean(hints.coarsePointer && hints.width && hints.width <= 820);
}

function currentDeviceHints(): DeviceHints {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return {};
  let coarse = false;
  try {
    coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    coarse = false;
  }
  return { userAgent: navigator.userAgent, coarsePointer: coarse, width: window.innerWidth };
}

/** Restore size limit for this device. Phones and desktops both accept backups up to 150 MB. */
/** Size of each slice read from a chosen backup file. Keeps the temporary read buffer small on low-memory phones. */
export const ZIP_READ_SLICE_BYTES = 1024 * 1024;

/**
 * Read a chosen backup file in slices into one buffer, instead of loading the whole file
 * with arrayBuffer() (which briefly holds a second full copy). The result is byte-identical,
 * so existing backups up to 150 MB scan and restore exactly as before.
 */
export async function readFileInSlices(
  file: Blob,
  sliceBytes: number = ZIP_READ_SLICE_BYTES
): Promise<Uint8Array> {
  const size = file.size;
  const out = new Uint8Array(size);
  const step = Math.max(1, Math.floor(sliceBytes));
  for (let offset = 0; offset < size; offset += step) {
    const end = Math.min(offset + step, size);
    const chunk = new Uint8Array(await file.slice(offset, end).arrayBuffer());
    if (chunk.byteLength !== end - offset) {
      throw new Error('The backup file changed while it was being read.');
    }
    out.set(chunk, offset);
  }
  return out;
}

export function zipRestoreLimitBytes(hints: DeviceHints = currentDeviceHints()): number {
  void hints;
  return ZIP_BACKUP_MAX_FILE_BYTES;
}

function mb(bytes: number): string {
  return Math.round(bytes / (1024 * 1024)) + ' MB';
}

/**
 * Copy of the archive for a backup file. Gift voucher codes are left out: restore never
 * imports them, so dropping them loses nothing and keeps redeemable codes out of a file
 * that may be shared. Guest-link tokens stay, because restore brings guest links back.
 */
export function archiveForBackup(state: HearthBoxState): HearthBoxState {
  return { ...state, giftVouchers: [] };
}

/** Build a ZIP with archive.json, manifest.json, photos/, and voice/. */
export async function createMediaZipBackup(state: HearthBoxState, stores: BackupStores = defaultStores()): Promise<ZipBackupResult> {
  const entries: { name: string; data: Uint8Array }[] = [];
  const manifest: MediaBackupManifest = {
    app: 'HearthBox',
    format: ZIP_BACKUP_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    photos: [],
    voiceNotes: [],
  };
  let total = 0;
  const encoder = new TextEncoder();
  try {
    const archive = encoder.encode(JSON.stringify({ exportedAt: manifest.exportedAt, app: 'HearthBox', version: 1, archive: archiveForBackup(state) }, null, 2));
    entries.push({ name: ARCHIVE, data: archive });
    total += archive.length;

    const photoIds = await stores.photos.listIds();
    for (const recipeId of photoIds) {
      const photo = await stores.photos.get(recipeId);
      if (!photo || !photo.blob || photo.blob.size <= 0) continue;
      const path = 'photos/' + safeSegment(recipeId) + '-' + manifest.photos.length + '.' + photoExtension(photo.mimeType || photo.blob.type);
      const data = await blobBytes(photo.blob);
      total += data.length;
      if (total > ZIP_BACKUP_MAX_TOTAL_BYTES) return tooLarge();
      entries.push({ name: path, data });
      manifest.photos.push({
        recipeId: photo.recipeId,
        path,
        mimeType: photo.mimeType || photo.blob.type || 'image/jpeg',
        width: photo.width,
        height: photo.height,
        byteSize: data.length,
        updatedAt: photo.updatedAt,
      });
    }

    const notes = await stores.voice.listAll();
    for (const note of notes) {
      if (!note.blob || note.blob.size <= 0) continue;
      const path = 'voice/' + safeSegment(note.id) + '-' + manifest.voiceNotes.length + '.' + voiceFileExtension(note.mimeType || note.blob.type);
      const data = await blobBytes(note.blob);
      total += data.length;
      if (total > ZIP_BACKUP_MAX_TOTAL_BYTES) return tooLarge();
      entries.push({ name: path, data });
      manifest.voiceNotes.push({
        id: note.id,
        recipeId: note.recipeId,
        path,
        prompt: note.prompt,
        author: note.author,
        mimeType: note.mimeType || note.blob.type || 'audio/webm',
        durationMs: note.durationMs,
        createdAt: note.createdAt,
      });
    }
    if (entries.length + 1 > ZIP_BACKUP_MAX_ENTRIES) {
      return { ok: false, reason: 'There are too many photos and voice notes for one backup. Download individual items instead.' };
    }
    entries.unshift({ name: MANIFEST, data: encoder.encode(JSON.stringify(manifest, null, 2)) });
    const zip = buildZip(entries);
    return {
      ok: true,
      blob: new Blob([zip as BlobPart], { type: 'application/zip' }),
      photoCount: manifest.photos.length,
      voiceCount: manifest.voiceNotes.length,
      bytes: zip.length,
    };
  } catch {
    return { ok: false, reason: 'Could not read photos or voice notes from this device. Try again, or use Backup JSON for recipe text.' };
  }
}

function tooLarge(): ZipBackupResult {
  return { ok: false, reason: 'Photos and voice notes are over 150 MB together, too large for one ZIP backup. Download individual items instead.' };
}


export interface ParsedMediaBackup {
  archive: HearthBoxState | null;
  photos: RecipePhotoRecord[];
  voiceNotes: VoiceNoteRecord[];
}

export type ParseBackupResult = { ok: true; backup: ParsedMediaBackup } | { ok: false; reason: string };

interface PhotoPlan {
  recipeId: string;
  path: string;
  mimeType: string;
  width: number;
  height: number;
  updatedAt: string;
}

interface VoicePlan {
  id: string;
  recipeId: string;
  path: string;
  prompt: string;
  author: string;
  mimeType: string;
  durationMs: number;
  createdAt: string;
}

export interface ScannedMediaBackup {
  archive: HearthBoxState | null;
  photos: PhotoPlan[];
  voiceNotes: VoicePlan[];
}

export type ScanBackupResult = { ok: true; backup: ScannedMediaBackup } | { ok: false; reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validArchive(v: unknown): v is HearthBoxState {
  if (!isRecord(v)) return false;
  const boxes = v.boxes;
  const recipes = v.recipes;
  if (!Array.isArray(boxes) || boxes.length === 0 || !Array.isArray(recipes)) return false;
  const boxOk = boxes.every((b) => isRecord(b) && typeof b.id === 'string' && typeof b.name === 'string');
  const recipeOk = recipes.every(
    (r) =>
      isRecord(r) &&
      typeof r.id === 'string' &&
      typeof r.title === 'string' &&
      typeof r.boxId === 'string' &&
      Array.isArray(r.ingredients) &&
      Array.isArray(r.steps) &&
      Array.isArray(r.variations) &&
      Array.isArray(r.memories)
  );
  return boxOk && recipeOk;
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

function looksLikeImage(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mime === 'image/png') return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === 'image/webp') return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45;
  // HEIC/HEIF: 'ftyp' box at offset 4
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

/**
 * Validate a ZIP backup one entry at a time, without copying every photo and voice note
 * into memory. Nothing is written.
 */
export function scanMediaZipBackup(bytes: Uint8Array, maxBytes: number = zipRestoreLimitBytes()): ScanBackupResult {
  if (bytes.length > maxBytes) {
    return { ok: false, reason: 'That backup is over ' + mb(maxBytes) + ', too large to restore on this device.' };
  }
  const zip = indexZip(bytes, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  });
  if (!zip.ok) return zip;
  const byName = new Map(zip.entries.map((e) => [e.name, e]));

  const manifestEntry = byName.get(MANIFEST);
  if (!manifestEntry) return { ok: false, reason: 'That ZIP is not a HearthBox backup with photos and voice notes.' };
  const manifestRead = readIndexedZipEntry(bytes, manifestEntry);
  if (!manifestRead.ok) return manifestRead;
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestRead.data));
  } catch {
    return { ok: false, reason: 'The backup list inside that ZIP is damaged.' };
  }
  if (!isRecord(manifest) || manifest.format !== ZIP_BACKUP_FORMAT || manifest.app !== 'HearthBox') {
    return { ok: false, reason: 'That ZIP is not a HearthBox backup with photos and voice notes.' };
  }
  if (manifest.version !== 1) return { ok: false, reason: 'That backup was made by a newer HearthBox. Update the app and try again.' };
  const photoList = Array.isArray(manifest.photos) ? manifest.photos : null;
  const voiceList = Array.isArray(manifest.voiceNotes) ? manifest.voiceNotes : null;
  if (!photoList || !voiceList) return { ok: false, reason: 'The backup list inside that ZIP is damaged.' };

  // Check every stored file's checksum, one entry at a time, before anything is restored.
  for (const entry of zip.entries) {
    const read = readIndexedZipEntry(bytes, entry);
    if (!read.ok) return read;
  }

  let archive: HearthBoxState | null = null;
  const archiveEntry = byName.get(ARCHIVE);
  if (archiveEntry) {
    const archiveRead = readIndexedZipEntry(bytes, archiveEntry);
    if (!archiveRead.ok) return archiveRead;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(archiveRead.data)) as unknown;
      const inner = isRecord(parsed) && 'archive' in parsed ? parsed.archive : parsed;
      if (!validArchive(inner)) return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
      archive = inner;
    } catch {
      return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
    }
  }

  const photos: PhotoPlan[] = [];
  const photoRecipes = new Set<string>();
  for (const item of photoList) {
    if (!isRecord(item) || typeof item.recipeId !== 'string' || !item.recipeId || typeof item.path !== 'string') {
      return { ok: false, reason: 'A photo entry in that backup is damaged. Nothing was changed.' };
    }
    if (!item.path.startsWith('photos/')) return { ok: false, reason: 'A photo entry in that backup points outside the photos folder. Nothing was changed.' };
    const entry = byName.get(item.path);
    if (!entry) return { ok: false, reason: 'A photo listed in that backup is missing. Nothing was changed.' };
    const read = readIndexedZipEntry(bytes, entry);
    if (!read.ok) return read;
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!IMAGE_TYPES.includes(mimeType) || !looksLikeImage(read.data, mimeType)) {
      return { ok: false, reason: 'A photo in that backup is not a supported image. Nothing was changed.' };
    }
    if (photoRecipes.has(item.recipeId)) continue;
    photoRecipes.add(item.recipeId);
    photos.push({
      recipeId: item.recipeId,
      path: item.path,
      mimeType,
      width: typeof item.width === 'number' && item.width > 0 ? Math.round(item.width) : 1,
      height: typeof item.height === 'number' && item.height > 0 ? Math.round(item.height) : 1,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    });
  }

  const voiceNotes: VoicePlan[] = [];
  const voiceIds = new Set<string>();
  for (const item of voiceList) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.recipeId !== 'string' ||
      !item.recipeId ||
      typeof item.path !== 'string'
    ) {
      return { ok: false, reason: 'A voice note entry in that backup is damaged. Nothing was changed.' };
    }
    if (!item.path.startsWith('voice/')) return { ok: false, reason: 'A voice note entry in that backup points outside the voice folder. Nothing was changed.' };
    const entry = byName.get(item.path);
    if (!entry) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    const read = readIndexedZipEntry(bytes, entry);
    if (!read.ok) return read;
    if (read.data.length === 0) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    if (read.data.length > 8 * 1024 * 1024) return { ok: false, reason: 'A voice note in that backup is too large. Nothing was changed.' };
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!mimeType.startsWith('audio/')) return { ok: false, reason: 'A voice note in that backup is not audio. Nothing was changed.' };
    if (voiceIds.has(item.id)) continue;
    voiceIds.add(item.id);
    const durationMs = typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? Math.max(0, Math.round(item.durationMs)) : 0;
    voiceNotes.push({
      id: item.id,
      recipeId: item.recipeId,
      path: item.path,
      prompt: typeof item.prompt === 'string' ? item.prompt.slice(0, 200) : 'A memory from the family kitchen',
      author: typeof item.author === 'string' && item.author.trim() ? item.author.trim().slice(0, 80) : 'Family storyteller',
      mimeType,
      durationMs,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
    });
  }

  return { ok: true, backup: { archive, photos, voiceNotes } };
}

/**
 * Validate a ZIP backup one entry at a time, without copying every photo and voice note
 * into memory. Nothing is written.
 */
/**
 * Same validation as scanMediaZipBackup, reading the ZIP directory and one entry at a time
 * straight from the picked file. The whole file is never loaded into memory.
 * Throws ZipReadCancelled when the signal is aborted. Nothing is written.
 */
export async function scanMediaZipBackupFromSource(
  source: ZipByteSource,
  maxBytes: number = zipRestoreLimitBytes(),
  signal?: AbortSignal
): Promise<ScanBackupResult> {
  if (source.size > maxBytes) {
    return { ok: false, reason: 'That backup is over ' + mb(maxBytes) + ', too large to restore on this device.' };
  }
  const zip = await indexZipFromSource(source, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  }, signal);
  if (!zip.ok) return zip;
  const byName = new Map(zip.entries.map((e) => [e.name, e]));

  const manifestEntry = byName.get(MANIFEST);
  if (!manifestEntry) return { ok: false, reason: 'That ZIP is not a HearthBox backup with photos and voice notes.' };
  const manifestRead = await readSourceZipEntry(source, manifestEntry, signal);
  if (!manifestRead.ok) return manifestRead;
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestRead.data));
  } catch {
    return { ok: false, reason: 'The backup list inside that ZIP is damaged.' };
  }
  if (!isRecord(manifest) || manifest.format !== ZIP_BACKUP_FORMAT || manifest.app !== 'HearthBox') {
    return { ok: false, reason: 'That ZIP is not a HearthBox backup with photos and voice notes.' };
  }
  if (manifest.version !== 1) return { ok: false, reason: 'That backup was made by a newer HearthBox. Update the app and try again.' };
  const photoList = Array.isArray(manifest.photos) ? manifest.photos : null;
  const voiceList = Array.isArray(manifest.voiceNotes) ? manifest.voiceNotes : null;
  if (!photoList || !voiceList) return { ok: false, reason: 'The backup list inside that ZIP is damaged.' };

  // Check every stored file's checksum, one entry at a time, before anything is restored.
  for (const entry of zip.entries) {
    const read = await readSourceZipEntry(source, entry, signal);
    if (!read.ok) return read;
  }

  let archive: HearthBoxState | null = null;
  const archiveEntry = byName.get(ARCHIVE);
  if (archiveEntry) {
    const archiveRead = await readSourceZipEntry(source, archiveEntry, signal);
    if (!archiveRead.ok) return archiveRead;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(archiveRead.data)) as unknown;
      const inner = isRecord(parsed) && 'archive' in parsed ? parsed.archive : parsed;
      if (!validArchive(inner)) return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
      archive = inner;
    } catch {
      return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
    }
  }

  const photos: PhotoPlan[] = [];
  const photoRecipes = new Set<string>();
  for (const item of photoList) {
    if (!isRecord(item) || typeof item.recipeId !== 'string' || !item.recipeId || typeof item.path !== 'string') {
      return { ok: false, reason: 'A photo entry in that backup is damaged. Nothing was changed.' };
    }
    if (!item.path.startsWith('photos/')) return { ok: false, reason: 'A photo entry in that backup points outside the photos folder. Nothing was changed.' };
    const entry = byName.get(item.path);
    if (!entry) return { ok: false, reason: 'A photo listed in that backup is missing. Nothing was changed.' };
    const read = await readSourceZipEntry(source, entry, signal);
    if (!read.ok) return read;
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!IMAGE_TYPES.includes(mimeType) || !looksLikeImage(read.data, mimeType)) {
      return { ok: false, reason: 'A photo in that backup is not a supported image. Nothing was changed.' };
    }
    if (photoRecipes.has(item.recipeId)) continue;
    photoRecipes.add(item.recipeId);
    photos.push({
      recipeId: item.recipeId,
      path: item.path,
      mimeType,
      width: typeof item.width === 'number' && item.width > 0 ? Math.round(item.width) : 1,
      height: typeof item.height === 'number' && item.height > 0 ? Math.round(item.height) : 1,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    });
  }

  const voiceNotes: VoicePlan[] = [];
  const voiceIds = new Set<string>();
  for (const item of voiceList) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.recipeId !== 'string' ||
      !item.recipeId ||
      typeof item.path !== 'string'
    ) {
      return { ok: false, reason: 'A voice note entry in that backup is damaged. Nothing was changed.' };
    }
    if (!item.path.startsWith('voice/')) return { ok: false, reason: 'A voice note entry in that backup points outside the voice folder. Nothing was changed.' };
    const entry = byName.get(item.path);
    if (!entry) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    const read = await readSourceZipEntry(source, entry, signal);
    if (!read.ok) return read;
    if (read.data.length === 0) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    if (read.data.length > 8 * 1024 * 1024) return { ok: false, reason: 'A voice note in that backup is too large. Nothing was changed.' };
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!mimeType.startsWith('audio/')) return { ok: false, reason: 'A voice note in that backup is not audio. Nothing was changed.' };
    if (voiceIds.has(item.id)) continue;
    voiceIds.add(item.id);
    const durationMs = typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? Math.max(0, Math.round(item.durationMs)) : 0;
    voiceNotes.push({
      id: item.id,
      recipeId: item.recipeId,
      path: item.path,
      prompt: typeof item.prompt === 'string' ? item.prompt.slice(0, 200) : 'A memory from the family kitchen',
      author: typeof item.author === 'string' && item.author.trim() ? item.author.trim().slice(0, 80) : 'Family storyteller',
      mimeType,
      durationMs,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
    });
  }

  return { ok: true, backup: { archive, photos, voiceNotes } };
}


function entryBytes(bytes: Uint8Array, byName: Map<string, ZipEntryIndex>, path: string): Uint8Array | null {
  const entry = byName.get(path);
  if (!entry) return null;
  const read = readIndexedZipEntry(bytes, entry);
  return read.ok ? read.data : null;
}

/** Parse and fully validate a ZIP backup without writing anything. Media is copied one entry at a time. */
export function parseMediaZipBackup(bytes: Uint8Array, maxBytes: number = zipRestoreLimitBytes()): ParseBackupResult {
  const scanned = scanMediaZipBackup(bytes, maxBytes);
  if (!scanned.ok) return scanned;
  const indexed = indexZip(bytes, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  });
  if (!indexed.ok) return indexed;
  const byName = new Map(indexed.entries.map((e) => [e.name, e]));
  const photos: RecipePhotoRecord[] = [];
  for (const item of scanned.backup.photos) {
    const data = entryBytes(bytes, byName, item.path);
    if (!data) return { ok: false, reason: 'A photo listed in that backup is missing. Nothing was changed.' };
    photos.push({
      recipeId: item.recipeId,
      blob: new Blob([data.slice() as BlobPart], { type: item.mimeType }),
      mimeType: item.mimeType,
      width: item.width,
      height: item.height,
      byteSize: data.length,
      updatedAt: item.updatedAt,
    });
  }
  const voiceNotes: VoiceNoteRecord[] = [];
  for (const item of scanned.backup.voiceNotes) {
    const data = entryBytes(bytes, byName, item.path);
    if (!data) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    voiceNotes.push({
      id: item.id,
      recipeId: item.recipeId,
      prompt: item.prompt,
      author: item.author,
      blob: new Blob([data.slice() as BlobPart], { type: item.mimeType }),
      mimeType: item.mimeType,
      durationMs: item.durationMs,
      createdAt: item.createdAt,
    });
  }
  return { ok: true, backup: { archive: scanned.backup.archive, photos, voiceNotes } };
}

export interface RestoreSummary {
  recipesAdded: number;
  boxesAdded: number;
  photosAdded: number;
  photosKept: number;
  voiceAdded: number;
  voiceKept: number;
}

export type RestoreResult =
  | { ok: true; state: HearthBoxState; summary: RestoreSummary }
  | { ok: false; reason: string };

/**
 * Merge backup into current state without deleting or overwriting anything already on the device.
 * Paid unlocks and gift vouchers always stay as they are on this device.
 */
export function mergeArchiveFromBackup(current: HearthBoxState, backup: HearthBoxState | null): { state: HearthBoxState; recipesAdded: number; boxesAdded: number } {
  if (!backup) return { state: current, recipesAdded: 0, boxesAdded: 0 };
  const boxIds = new Set(current.boxes.map((b) => b.id));
  const newBoxes = backup.boxes.filter((b) => !boxIds.has(b.id));
  const recipeIds = new Set(current.recipes.map((r) => r.id));
  const newRecipes = backup.recipes.filter((r) => !recipeIds.has(r.id));
  const guestIds = new Set(current.guestLinks.map((g) => g.id));
  const newGuests = (Array.isArray(backup.guestLinks) ? backup.guestLinks : []).filter((g) => isRecord(g) && typeof g.id === 'string' && !guestIds.has(g.id));
  return {
    state: {
      ...current,
      boxes: [...current.boxes, ...newBoxes],
      recipes: [...current.recipes, ...newRecipes],
      guestLinks: [...current.guestLinks, ...newGuests],
      unlockedSkus: current.unlockedSkus,
      giftVouchers: current.giftVouchers,
    },
    recipesAdded: newRecipes.length,
    boxesAdded: newBoxes.length,
  };
}


async function rollbackAdded(
  stores: BackupStores,
  writtenPhotos: string[],
  writtenVoice: string[]
): Promise<boolean> {
  let ok = true;
  for (const id of writtenPhotos) {
    try {
      await stores.photos.delete(id);
    } catch {
      ok = false;
    }
  }
  for (const id of writtenVoice) {
    try {
      await stores.voice.remove(id);
    } catch {
      ok = false;
    }
  }
  return ok;
}

function rollbackMessage(base: string, rolledBack: boolean): string {
  if (rolledBack) return base + ' Nothing was changed. Free up storage and try again.';
  return base + ' Some photos or voice notes from this backup could not be removed afterward, so this phone may still have part of the restore. Free up storage and try again.';
}

export async function restoreMediaZipBackup(
  bytes: Uint8Array,
  current: HearthBoxState,
  stores: BackupStores = defaultStores(),
  saveArchive: (next: HearthBoxState) => boolean = saveArchiveState,
  maxBytes: number = zipRestoreLimitBytes()
): Promise<RestoreResult> {
  const scanned = scanMediaZipBackup(bytes, maxBytes);
  if (!scanned.ok) return scanned;
  const { backup } = scanned;
  const indexed = indexZip(bytes, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  });
  if (!indexed.ok) return indexed;
  const byName = new Map(indexed.entries.map((e) => [e.name, e]));
  const merged = mergeArchiveFromBackup(current, backup.archive);
  const summary: RestoreSummary = {
    recipesAdded: merged.recipesAdded,
    boxesAdded: merged.boxesAdded,
    photosAdded: 0,
    photosKept: 0,
    voiceAdded: 0,
    voiceKept: 0,
  };

  // Decide what to add before writing, so a read failure changes nothing.
  const photosToWrite: PhotoPlan[] = [];
  const voiceToWrite: VoicePlan[] = [];
  try {
    for (const photo of backup.photos) {
      const existing = await stores.photos.get(photo.recipeId);
      if (existing) summary.photosKept++;
      else photosToWrite.push(photo);
    }
    const existingVoice = await stores.voice.listAll();
    const existingIds = new Set(existingVoice.map((n) => n.id));
    const perRecipe = new Map<string, number>();
    for (const n of existingVoice) perRecipe.set(n.recipeId, (perRecipe.get(n.recipeId) ?? 0) + 1);
    for (const note of backup.voiceNotes) {
      if (existingIds.has(note.id)) {
        summary.voiceKept++;
        continue;
      }
      const count = perRecipe.get(note.recipeId) ?? 0;
      if (count >= 6) {
        summary.voiceKept++;
        continue;
      }
      perRecipe.set(note.recipeId, count + 1);
      voiceToWrite.push(note);
    }
  } catch {
    return { ok: false, reason: 'Could not read what is already saved on this device. Nothing was changed.' };
  }

  const writtenPhotos: string[] = [];
  const writtenVoice: string[] = [];
  try {
    // Restore one ZIP entry at a time so a large backup does not keep every photo and voice note in memory.
    for (const photo of photosToWrite) {
      const data = entryBytes(bytes, byName, photo.path);
      if (!data) throw new Error('missing photo');
      const record: RecipePhotoRecord = {
        recipeId: photo.recipeId,
        blob: new Blob([data.slice() as BlobPart], { type: photo.mimeType }),
        mimeType: photo.mimeType,
        width: photo.width,
        height: photo.height,
        byteSize: data.length,
        updatedAt: photo.updatedAt,
      };
      await stores.photos.put(record);
      writtenPhotos.push(photo.recipeId);
    }
    for (const note of voiceToWrite) {
      const data = entryBytes(bytes, byName, note.path);
      if (!data) throw new Error('missing voice');
      const record: VoiceNoteRecord = {
        id: note.id,
        recipeId: note.recipeId,
        prompt: note.prompt,
        author: note.author,
        blob: new Blob([data.slice() as BlobPart], { type: note.mimeType }),
        mimeType: note.mimeType,
        durationMs: note.durationMs,
        createdAt: note.createdAt,
      };
      await stores.voice.put(record);
      writtenVoice.push(note.id);
    }
  } catch {
    const rolledBack = await rollbackAdded(stores, writtenPhotos, writtenVoice);
    return { ok: false, reason: rollbackMessage('Could not save the restored photos or voice notes.', rolledBack) };
  }
  let saved = false;
  try {
    saved = saveArchive(merged.state) !== false;
  } catch {
    saved = false;
  }
  if (!saved) {
    const rolledBack = await rollbackAdded(stores, writtenPhotos, writtenVoice);
    return { ok: false, reason: rollbackMessage('Could not save the restored recipes on this device.', rolledBack) };
  }
  summary.photosAdded = writtenPhotos.length;
  summary.voiceAdded = writtenVoice.length;
  return { ok: true, state: merged.state, summary };
}

/**
 * Restore straight from the picked file. The backup is checked again first, reading the ZIP
 * directory and one entry at a time, so the whole file is never held in memory.
 * If the file changed since it was checked, the new check rejects it before anything is written.
 */
export async function restoreMediaZipBackupFromSource(
  source: ZipByteSource,
  current: HearthBoxState,
  stores: BackupStores = defaultStores(),
  saveArchive: (next: HearthBoxState) => boolean = saveArchiveState,
  maxBytes: number = zipRestoreLimitBytes()
): Promise<RestoreResult> {
  const scanned = await scanMediaZipBackupFromSource(source, maxBytes);
  if (!scanned.ok) return scanned;
  const { backup } = scanned;
  const indexed = await indexZipFromSource(source, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  });
  if (!indexed.ok) return indexed;
  const byName = new Map(indexed.entries.map((e) => [e.name, e]));
  const merged = mergeArchiveFromBackup(current, backup.archive);
  const summary: RestoreSummary = {
    recipesAdded: merged.recipesAdded,
    boxesAdded: merged.boxesAdded,
    photosAdded: 0,
    photosKept: 0,
    voiceAdded: 0,
    voiceKept: 0,
  };

  // Decide what to add before writing, so a read failure changes nothing.
  const photosToWrite: PhotoPlan[] = [];
  const voiceToWrite: VoicePlan[] = [];
  try {
    for (const photo of backup.photos) {
      const existing = await stores.photos.get(photo.recipeId);
      if (existing) summary.photosKept++;
      else photosToWrite.push(photo);
    }
    const existingVoice = await stores.voice.listAll();
    const existingIds = new Set(existingVoice.map((n) => n.id));
    const perRecipe = new Map<string, number>();
    for (const n of existingVoice) perRecipe.set(n.recipeId, (perRecipe.get(n.recipeId) ?? 0) + 1);
    for (const note of backup.voiceNotes) {
      if (existingIds.has(note.id)) {
        summary.voiceKept++;
        continue;
      }
      const count = perRecipe.get(note.recipeId) ?? 0;
      if (count >= 6) {
        summary.voiceKept++;
        continue;
      }
      perRecipe.set(note.recipeId, count + 1);
      voiceToWrite.push(note);
    }
  } catch {
    return { ok: false, reason: 'Could not read what is already saved on this device. Nothing was changed.' };
  }

  const writtenPhotos: string[] = [];
  const writtenVoice: string[] = [];
  try {
    // Restore one ZIP entry at a time so a large backup does not keep every photo and voice note in memory.
    for (const photo of photosToWrite) {
      const photoEntry = byName.get(photo.path);
      const photoRead = photoEntry ? await readSourceZipEntry(source, photoEntry) : null;
      const data = photoRead && photoRead.ok ? photoRead.data : null;
      if (!data) throw new Error('missing photo');
      const record: RecipePhotoRecord = {
        recipeId: photo.recipeId,
        blob: new Blob([data.slice() as BlobPart], { type: photo.mimeType }),
        mimeType: photo.mimeType,
        width: photo.width,
        height: photo.height,
        byteSize: data.length,
        updatedAt: photo.updatedAt,
      };
      await stores.photos.put(record);
      writtenPhotos.push(photo.recipeId);
    }
    for (const note of voiceToWrite) {
      const noteEntry = byName.get(note.path);
      const noteRead = noteEntry ? await readSourceZipEntry(source, noteEntry) : null;
      const data = noteRead && noteRead.ok ? noteRead.data : null;
      if (!data) throw new Error('missing voice');
      const record: VoiceNoteRecord = {
        id: note.id,
        recipeId: note.recipeId,
        prompt: note.prompt,
        author: note.author,
        blob: new Blob([data.slice() as BlobPart], { type: note.mimeType }),
        mimeType: note.mimeType,
        durationMs: note.durationMs,
        createdAt: note.createdAt,
      };
      await stores.voice.put(record);
      writtenVoice.push(note.id);
    }
  } catch {
    const rolledBack = await rollbackAdded(stores, writtenPhotos, writtenVoice);
    return { ok: false, reason: rollbackMessage('Could not save the restored photos or voice notes.', rolledBack) };
  }
  let saved = false;
  try {
    saved = saveArchive(merged.state) !== false;
  } catch {
    saved = false;
  }
  if (!saved) {
    const rolledBack = await rollbackAdded(stores, writtenPhotos, writtenVoice);
    return { ok: false, reason: rollbackMessage('Could not save the restored recipes on this device.', rolledBack) };
  }
  summary.photosAdded = writtenPhotos.length;
  summary.voiceAdded = writtenVoice.length;
  return { ok: true, state: merged.state, summary };
}

export function describeRestoreSummary(s: RestoreSummary): string {
  const parts = [
    s.recipesAdded + (s.recipesAdded === 1 ? ' recipe' : ' recipes'),
    s.photosAdded + (s.photosAdded === 1 ? ' photo' : ' photos'),
    s.voiceAdded + (s.voiceAdded === 1 ? ' voice note' : ' voice notes'),
  ];
  let text = 'Restored ' + parts.join(', ') + '.';
  const kept = s.photosKept + s.voiceKept;
  if (kept > 0) text += ' ' + kept + ' already on this phone ' + (kept === 1 ? 'was' : 'were') + ' kept as ' + (kept === 1 ? 'it is' : 'they are') + '.';
  if (s.recipesAdded + s.photosAdded + s.voiceAdded === 0 && kept === 0) text = 'That backup had nothing new to restore.';
  return text;
}

export { blobByteSource, ZipReadCancelled };
export type { ZipByteSource };
