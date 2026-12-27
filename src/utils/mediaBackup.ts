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
import { buildZip, readZip } from './zip';
import { saveArchiveState } from './archiveStore';

export const ZIP_BACKUP_MAX_FILE_BYTES = 150 * 1024 * 1024;
export const ZIP_BACKUP_MAX_ENTRIES = 2000;
export const ZIP_BACKUP_MAX_ENTRY_BYTES = 25 * 1024 * 1024;
export const ZIP_BACKUP_MAX_TOTAL_BYTES = 150 * 1024 * 1024;
/** Phones have less memory, so restoring is capped lower there. */
export const ZIP_BACKUP_PHONE_MAX_FILE_BYTES = 50 * 1024 * 1024;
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

/** Restore size limit for this device: 50 MB on phones and tablets, 150 MB elsewhere. */
export function zipRestoreLimitBytes(hints: DeviceHints = currentDeviceHints()): number {
  return isPhoneLikeDevice(hints) ? ZIP_BACKUP_PHONE_MAX_FILE_BYTES : ZIP_BACKUP_MAX_FILE_BYTES;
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

/** Parse and fully validate a ZIP backup without writing anything. */
export function parseMediaZipBackup(bytes: Uint8Array, maxBytes: number = zipRestoreLimitBytes()): ParseBackupResult {
  if (bytes.length > maxBytes) {
    return { ok: false, reason: 'That backup is over ' + mb(maxBytes) + ', too large to restore on this device.' };
  }
  const zip = readZip(bytes, {
    maxEntries: ZIP_BACKUP_MAX_ENTRIES,
    maxEntryBytes: ZIP_BACKUP_MAX_ENTRY_BYTES,
    maxTotalBytes: Math.min(ZIP_BACKUP_MAX_TOTAL_BYTES, maxBytes),
  });
  if (!zip.ok) return zip;
  const byName = new Map(zip.entries.map((e) => [e.name, e.data]));
  const manifestBytes = byName.get(MANIFEST);
  if (!manifestBytes) return { ok: false, reason: 'That ZIP is not a HearthBox backup with photos and voice notes.' };
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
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

  let archive: HearthBoxState | null = null;
  const archiveBytes = byName.get(ARCHIVE);
  if (archiveBytes) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(archiveBytes)) as unknown;
      const inner = isRecord(parsed) && 'archive' in parsed ? parsed.archive : parsed;
      if (!validArchive(inner)) return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
      archive = inner;
    } catch {
      return { ok: false, reason: 'The recipe text inside that backup is damaged. Nothing was changed.' };
    }
  }

  const photos: RecipePhotoRecord[] = [];
  const photoRecipes = new Set<string>();
  for (const item of photoList) {
    if (!isRecord(item) || typeof item.recipeId !== 'string' || !item.recipeId || typeof item.path !== 'string') {
      return { ok: false, reason: 'A photo entry in that backup is damaged. Nothing was changed.' };
    }
    if (!item.path.startsWith('photos/')) return { ok: false, reason: 'A photo entry in that backup points outside the photos folder. Nothing was changed.' };
    const data = byName.get(item.path);
    if (!data) return { ok: false, reason: 'A photo listed in that backup is missing. Nothing was changed.' };
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!IMAGE_TYPES.includes(mimeType) || !looksLikeImage(data, mimeType)) {
      return { ok: false, reason: 'A photo in that backup is not a supported image. Nothing was changed.' };
    }
    if (photoRecipes.has(item.recipeId)) continue;
    photoRecipes.add(item.recipeId);
    photos.push({
      recipeId: item.recipeId,
      blob: new Blob([data as BlobPart], { type: mimeType }),
      mimeType,
      width: typeof item.width === 'number' && item.width > 0 ? Math.round(item.width) : 1,
      height: typeof item.height === 'number' && item.height > 0 ? Math.round(item.height) : 1,
      byteSize: data.length,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
    });
  }

  const voiceNotes: VoiceNoteRecord[] = [];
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
    const data = byName.get(item.path);
    if (!data || data.length === 0) return { ok: false, reason: 'A voice note listed in that backup is missing. Nothing was changed.' };
    if (data.length > 8 * 1024 * 1024) return { ok: false, reason: 'A voice note in that backup is too large. Nothing was changed.' };
    const mimeType = typeof item.mimeType === 'string' ? item.mimeType.toLowerCase() : '';
    if (!mimeType.startsWith('audio/')) return { ok: false, reason: 'A voice note in that backup is not audio. Nothing was changed.' };
    if (voiceIds.has(item.id)) continue;
    voiceIds.add(item.id);
    const durationMs = typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) ? Math.max(0, Math.round(item.durationMs)) : 0;
    voiceNotes.push({
      id: item.id,
      recipeId: item.recipeId,
      prompt: typeof item.prompt === 'string' ? item.prompt.slice(0, 200) : 'A memory from the family kitchen',
      author: typeof item.author === 'string' && item.author.trim() ? item.author.trim().slice(0, 80) : 'Family storyteller',
      blob: new Blob([data as BlobPart], { type: mimeType }),
      mimeType,
      durationMs,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
    });
  }

  return { ok: true, backup: { archive, photos, voiceNotes } };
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

export async function restoreMediaZipBackup(
  bytes: Uint8Array,
  current: HearthBoxState,
  stores: BackupStores = defaultStores(),
  saveArchive: (next: HearthBoxState) => boolean = saveArchiveState,
  maxBytes: number = zipRestoreLimitBytes()
): Promise<RestoreResult> {
  const parsed = parseMediaZipBackup(bytes, maxBytes);
  if (!parsed.ok) return parsed;
  const { backup } = parsed;
  const merged = mergeArchiveFromBackup(current, backup.archive);
  const summary: RestoreSummary = {
    recipesAdded: merged.recipesAdded,
    boxesAdded: merged.boxesAdded,
    photosAdded: 0,
    photosKept: 0,
    voiceAdded: 0,
    voiceKept: 0,
  };

  // Plan writes first so a read failure changes nothing.
  const photosToWrite: RecipePhotoRecord[] = [];
  const voiceToWrite: VoiceNoteRecord[] = [];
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
    for (const photo of photosToWrite) {
      await stores.photos.put(photo);
      writtenPhotos.push(photo.recipeId);
    }
    for (const note of voiceToWrite) {
      await stores.voice.put(note);
      writtenVoice.push(note.id);
    }
  } catch {
    // Roll back anything this restore added so the device is left as it was.
    for (const id of writtenPhotos) await stores.photos.delete(id).catch(() => undefined);
    for (const id of writtenVoice) await stores.voice.remove(id).catch(() => undefined);
    return { ok: false, reason: 'Could not save the restored photos or voice notes. Nothing was changed. Free up storage and try again.' };
  }
  // Persist the merged recipes here so a storage failure is reported and the media
  // this restore added can be rolled back, instead of leaving media without its recipes.
  let saved = false;
  try {
    saved = saveArchive(merged.state) !== false;
  } catch {
    saved = false;
  }
  if (!saved) {
    for (const id of writtenPhotos) await stores.photos.delete(id).catch(() => undefined);
    for (const id of writtenVoice) await stores.voice.remove(id).catch(() => undefined);
    return { ok: false, reason: 'Could not save the restored recipes on this device. Nothing was changed. Free up storage and try again.' };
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
