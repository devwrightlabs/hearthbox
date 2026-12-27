import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SEED_ARCHIVE_STATE, type HearthBoxState } from '../data/seedArchive.ts';
import { createMemoryPhotoStore, type RecipePhotoRecord } from '../utils/recipePhotoCards.ts';
import { createMemoryVoiceStore, saveVoiceNote, type VoiceNoteRecord, type VoiceNoteStore } from '../utils/voiceNotes.ts';
import {
  createMediaZipBackup,
  describeRestoreSummary,
  mergeArchiveFromBackup,
  parseMediaZipBackup,
  restoreMediaZipBackup,
} from '../utils/mediaBackup.ts';
import { buildZip, readZip } from '../utils/zip.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 5, 5, 5, 5]);

function photo(recipeId: string): RecipePhotoRecord {
  return { recipeId, blob: new Blob([JPEG], { type: 'image/jpeg' }), mimeType: 'image/jpeg', width: 800, height: 600, byteSize: JPEG.length, updatedAt: '2026-12-01T00:00:00.000Z' };
}
function note(id: string, recipeId: string): VoiceNoteRecord {
  return { id, recipeId, prompt: 'Sunday gravy', author: 'Nonna', blob: new Blob([AUDIO], { type: 'audio/webm' }), mimeType: 'audio/webm', durationMs: 4200, createdAt: '2026-12-01T00:00:00.000Z' };
}
const state = (): HearthBoxState => structuredClone(SEED_ARCHIVE_STATE);

describe('Voice note store errors', () => {
  it('returns a friendly error when listing saved notes fails', async () => {
    const base = createMemoryVoiceStore();
    const failing: VoiceNoteStore = { ...base, list: async () => { throw new Error('IndexedDB boom'); } };
    const res = await saveVoiceNote({ recipeId: 'r1', prompt: 'p', author: 'a', blob: new Blob([AUDIO], { type: 'audio/webm' }), durationMs: 3000 }, failing);
    assert.equal(res.ok, false);
    assert.match((res as { reason: string }).reason, /Could not check the voice notes/);
  });
});

describe('ZIP container', () => {
  it('round-trips stored entries', () => {
    const zip = buildZip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }, { name: 'dir/b.bin', data: JPEG }]);
    const read = readZip(zip, { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 5000 });
    assert.equal(read.ok, true);
    if (read.ok) {
      assert.deepEqual(read.entries.map((e) => e.name), ['a.txt', 'dir/b.bin']);
      assert.deepEqual([...read.entries[1].data], [...JPEG]);
    }
  });

  it('rejects traversal names, corruption, and size limits', () => {
    assert.throws(() => buildZip([{ name: '../evil', data: JPEG }]));
    const zip = buildZip([{ name: 'a.bin', data: JPEG }]);
    const corrupt = zip.slice();
    corrupt[30 + 'a.bin'.length + 2] ^= 0xff;
    assert.equal(readZip(corrupt, { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 5000 }).ok, false);
    assert.equal(readZip(zip, { maxEntries: 10, maxEntryBytes: 4, maxTotalBytes: 5000 }).ok, false);
    assert.equal(readZip(new Uint8Array([1, 2, 3]), { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 5000 }).ok, false);
  });
});

describe('ZIP media backup', () => {
  it('includes photos and voice notes and restores them on an empty device', async () => {
    const src = { photos: createMemoryPhotoStore([photo('rec-a')]), voice: createMemoryVoiceStore([note('vn1', 'rec-a'), note('vn2', 'rec-b')]) };
    const backup = await createMediaZipBackup(state(), src);
    assert.equal(backup.ok, true);
    if (!backup.ok) return;
    assert.equal(backup.photoCount, 1);
    assert.equal(backup.voiceCount, 2);
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const parsed = parseMediaZipBackup(bytes);
    assert.equal(parsed.ok, true);

    const dst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const restored = await restoreMediaZipBackup(bytes, state(), dst);
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.summary.photosAdded, 1);
    assert.equal(restored.summary.voiceAdded, 2);
    const p = await dst.photos.get('rec-a');
    assert.ok(p);
    assert.deepEqual([...new Uint8Array(await p!.blob.arrayBuffer())], [...JPEG]);
    assert.equal((await dst.voice.list('rec-b')).length, 1);
  });

  it('never overwrites photos or voice notes already on the device', async () => {
    const src = { photos: createMemoryPhotoStore([photo('rec-a')]), voice: createMemoryVoiceStore([note('vn1', 'rec-a')]) };
    const backup = await createMediaZipBackup(state(), src);
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const localPhoto = { ...photo('rec-a'), width: 123 };
    const localNote = { ...note('vn1', 'rec-a'), author: 'Local author' };
    const dst = { photos: createMemoryPhotoStore([localPhoto]), voice: createMemoryVoiceStore([localNote]) };
    const restored = await restoreMediaZipBackup(bytes, state(), dst);
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.summary.photosKept, 1);
    assert.equal(restored.summary.voiceKept, 1);
    assert.equal((await dst.photos.get('rec-a'))!.width, 123);
    assert.equal((await dst.voice.list('rec-a'))[0].author, 'Local author');
    assert.match(describeRestoreSummary(restored.summary), /kept/);
  });

  it('adds missing recipes but keeps local edits and never imports paid unlocks', () => {
    const current = state();
    const backup = state();
    const removed = backup.recipes[0];
    current.recipes = current.recipes.filter((r) => r.id !== removed.id);
    backup.recipes[1] = { ...backup.recipes[1], title: 'Old backup title' };
    current.recipes = current.recipes.map((r) => (r.id === backup.recipes[1].id ? { ...r, title: 'Local title' } : r));
    backup.unlockedSkus = ['heirloom_cookbook_pack', 'family_archive_pass'];
    const merged = mergeArchiveFromBackup(current, backup);
    assert.equal(merged.recipesAdded, 1);
    assert.equal(merged.state.recipes.find((r) => r.id === backup.recipes[1].id)!.title, 'Local title');
    assert.deepEqual(merged.state.unlockedSkus, current.unlockedSkus);
  });

  it('rejects damaged, foreign, and oversized backups without writing', async () => {
    const dst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const foreign = buildZip([{ name: 'readme.txt', data: new TextEncoder().encode('hi') }]);
    const r1 = await restoreMediaZipBackup(foreign, state(), dst);
    assert.equal(r1.ok, false);

    const badPhoto = buildZip([
      { name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify({ app: 'HearthBox', format: 'hearthbox-media-backup', version: 1, photos: [{ recipeId: 'x', path: 'photos/x.jpg', mimeType: 'image/jpeg' }], voiceNotes: [] })) },
      { name: 'photos/x.jpg', data: new TextEncoder().encode('<script>not an image</script>') },
    ]);
    const r2 = await restoreMediaZipBackup(badPhoto, state(), dst);
    assert.equal(r2.ok, false);
    assert.equal((await dst.photos.listIds()).length, 0);

    const traversal = buildZip([{ name: 'xx/manifest.json', data: new Uint8Array([1]) }]);
    // Rewrite the stored name to '../manifest.json' in both headers, as a malicious file could.
    const needle = new TextEncoder().encode('xx/manifest.json');
    for (let i = 0; i + needle.length <= traversal.length; i++) {
      if (needle.every((b, j) => traversal[i + j] === b)) traversal.set(new TextEncoder().encode('../manifest.json'), i);
    }
    assert.equal(parseMediaZipBackup(traversal).ok, false);
  });

  it('rolls back added media if a write fails midway', async () => {
    const src = { photos: createMemoryPhotoStore([photo('rec-a'), photo('rec-b')]), voice: createMemoryVoiceStore([note('vn1', 'rec-a')]) };
    const backup = await createMediaZipBackup(state(), src);
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const photos = createMemoryPhotoStore();
    let puts = 0;
    const flaky = { ...photos, put: async (rec: RecipePhotoRecord) => { puts++; if (puts === 2) throw new Error('quota'); await photos.put(rec); } };
    const voice = createMemoryVoiceStore();
    const res = await restoreMediaZipBackup(bytes, state(), { photos: flaky, voice });
    assert.equal(res.ok, false);
    assert.equal((await photos.listIds()).length, 0);
    assert.equal((await voice.listAll()).length, 0);
  });
});

describe('ZIP backup follow-ups', () => {
  it('reports a failed archive save and rolls back the media that restore added', async () => {
    const src = { photos: createMemoryPhotoStore([photo('rec-a')]), voice: createMemoryVoiceStore([note('vn1', 'rec-a')]) };
    const backup = await createMediaZipBackup(state(), src);
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const dst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const res = await restoreMediaZipBackup(bytes, state(), dst, () => false);
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.match(res.reason, /Could not save the restored recipes/);
    assert.equal((await dst.photos.listIds()).length, 0);
    assert.equal((await dst.voice.listAll()).length, 0);

    const throwing = await restoreMediaZipBackup(bytes, state(), dst, () => { throw new Error('quota'); });
    assert.equal(throwing.ok, false);
    assert.equal((await dst.photos.listIds()).length, 0);

    let savedState: HearthBoxState | null = null;
    const ok = await restoreMediaZipBackup(bytes, state(), dst, (next) => { savedState = next; return true; });
    assert.equal(ok.ok, true);
    assert.ok(savedState);
    assert.equal((await dst.photos.listIds()).length, 1);
  });

  it('saveArchiveState reports storage failures', async () => {
    const { saveArchiveState } = await import('../utils/archiveStore.ts');
    const g = globalThis as { window?: unknown };
    const had = 'window' in g;
    const prev = g.window;
    try {
      g.window = { localStorage: { setItem: () => { throw new Error('QuotaExceededError'); } } };
      assert.equal(saveArchiveState(state()), false);
      let stored = '';
      g.window = { localStorage: { setItem: (_k: string, v: string) => { stored = v; } } };
      assert.equal(saveArchiveState(state()), true);
      assert.ok(stored.includes('recipes'));
    } finally {
      if (had) g.window = prev; else delete g.window;
    }
  });

  it('leaves gift voucher codes out of the ZIP but keeps guest links', async () => {
    const s = state();
    s.giftVouchers = [{ code: 'GIFT-SECRET-123', sku: 'family_archive_pass', recipientName: 'Aunt', piPaid: '1', createdAt: 'Today' }];
    s.guestLinks = [{ id: 'g1', boxId: s.boxes[0].id, token: 'guest-token-abc', scope: 'view', label: 'Family', createdAt: 'Today', active: true }];
    const backup = await createMediaZipBackup(s, { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() });
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const zip = readZip(bytes, { maxEntries: 10, maxEntryBytes: 1e7, maxTotalBytes: 1e7 });
    assert.equal(zip.ok, true);
    if (!zip.ok) return;
    const archiveText = new TextDecoder().decode(zip.entries.find((e) => e.name === 'archive.json')!.data);
    assert.equal(archiveText.includes('GIFT-SECRET-123'), false);
    assert.equal(archiveText.includes('guest-token-abc'), true);
    assert.equal(s.giftVouchers.length, 1, 'local vouchers are untouched');
  });

  it('lets phones restore backups up to the same 150 MB limit used to create them', async () => {
    const { zipRestoreLimitBytes, ZIP_BACKUP_PHONE_MAX_FILE_BYTES, ZIP_BACKUP_MAX_FILE_BYTES } = await import('../utils/mediaBackup.ts');
    assert.equal(zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile' }), ZIP_BACKUP_MAX_FILE_BYTES);
    assert.equal(zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile' }), ZIP_BACKUP_MAX_FILE_BYTES);
    assert.equal(zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', coarsePointer: true }), ZIP_BACKUP_MAX_FILE_BYTES);
    assert.equal(zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', coarsePointer: false, width: 1440 }), ZIP_BACKUP_MAX_FILE_BYTES);
    assert.equal(ZIP_BACKUP_PHONE_MAX_FILE_BYTES, ZIP_BACKUP_MAX_FILE_BYTES);
    assert.equal(ZIP_BACKUP_MAX_FILE_BYTES, 150 * 1024 * 1024);

    const backup = await createMediaZipBackup(state(), { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() });
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const tooBigForPhone = parseMediaZipBackup(bytes, bytes.length - 1);
    assert.equal(tooBigForPhone.ok, false);
    if (!tooBigForPhone.ok) assert.match(tooBigForPhone.reason, /too large to restore/);
    assert.equal(parseMediaZipBackup(bytes, bytes.length).ok, true);
  });
});


describe('Phone restore of backups over 50 MB', () => {
  it('restores a backup over 50 MB on a phone', async () => {
    const { zipRestoreLimitBytes } = await import('../utils/mediaBackup.ts');
    const phoneLimit = zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile' });
    const chunk = 20 * 1024 * 1024;
    const jpeg = new Uint8Array(chunk);
    jpeg[0] = 0xff; jpeg[1] = 0xd8; jpeg[2] = 0xff; jpeg[3] = 0xe0;
    const photos = ['rec-big-a', 'rec-big-b', 'rec-big-c'].map((recipeId) => ({
      recipeId,
      blob: new Blob([jpeg], { type: 'image/jpeg' }),
      mimeType: 'image/jpeg',
      width: 800,
      height: 600,
      byteSize: jpeg.length,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }));
    const backup = await createMediaZipBackup(state(), { photos: createMemoryPhotoStore(photos), voice: createMemoryVoiceStore() });
    assert.equal(backup.ok, true);
    if (!backup.ok) return;
    assert.ok(backup.bytes > 50 * 1024 * 1024, 'backup is over 50 MB');
    assert.ok(backup.bytes <= phoneLimit, 'backup is within the phone restore limit');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const dst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const restored = await restoreMediaZipBackup(bytes, state(), dst, () => true, phoneLimit);
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.summary.photosAdded, 3);
    for (const id of ['rec-big-a', 'rec-big-b', 'rec-big-c']) {
      const saved = await dst.photos.get(id);
      assert.ok(saved);
      assert.equal(saved!.blob.size, chunk);
    }
  });

  it('says when rollback could not remove restored media', async () => {
    const src = { photos: createMemoryPhotoStore([photo('rec-a'), photo('rec-b')]), voice: createMemoryVoiceStore([note('vn1', 'rec-a')]) };
    const backup = await createMediaZipBackup(state(), src);
    if (!backup.ok) throw new Error('backup failed');
    const bytes = new Uint8Array(await backup.blob.arrayBuffer());
    const photos = createMemoryPhotoStore();
    let puts = 0;
    const flaky = {
      ...photos,
      put: async (rec: RecipePhotoRecord) => {
        puts++;
        if (puts === 2) throw new Error('quota');
        await photos.put(rec);
      },
      delete: async () => { throw new Error('delete failed'); },
    };
    const voice = createMemoryVoiceStore();
    const res = await restoreMediaZipBackup(bytes, state(), { photos: flaky, voice });
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.doesNotMatch(res.reason, /Nothing was changed/);
    assert.match(res.reason, /could not be removed/);
    assert.equal((await photos.listIds()).length, 1);
  });

  it('shows an error when an ordinary edit cannot be saved', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    assert.equal(src.includes('if (!saveArchiveState(archive))'), true);
    assert.match(src, /Could not save your changes on this device/);
  });
});


describe('Reading a chosen backup in slices', () => {
  it('returns the same bytes as a whole-file read and never reads more than one slice at a time', async () => {
    const { readFileInSlices } = await import('../utils/mediaBackup.ts');
    const data = new Uint8Array(10_003).map((_, i) => (i * 31) & 0xff);
    const ranges: number[] = [];
    const file = new Blob([data]);
    const tracked = {
      size: file.size,
      slice(start: number, end: number) {
        ranges.push(end - start);
        return file.slice(start, end);
      },
    } as unknown as Blob;
    const read = await readFileInSlices(tracked, 1024);
    assert.deepEqual([...read], [...new Uint8Array(await file.arrayBuffer())]);
    assert.equal(read.byteLength, data.byteLength);
    assert.ok(ranges.length > 1, 'file was read in more than one slice');
    assert.ok(Math.max(...ranges) <= 1024, 'no slice is larger than the slice size');
  });

  it('reads an empty file and a file smaller than one slice', async () => {
    const { readFileInSlices } = await import('../utils/mediaBackup.ts');
    assert.equal((await readFileInSlices(new Blob([]))).byteLength, 0);
    const small = new Uint8Array([1, 2, 3]);
    assert.deepEqual([...(await readFileInSlices(new Blob([small])))], [1, 2, 3]);
  });

  it('scans and restores a phone backup over 50 MB after reading it in slices, and still rejects a corrupt one before writing', async () => {
    const { readFileInSlices, scanMediaZipBackup, zipRestoreLimitBytes } = await import('../utils/mediaBackup.ts');
    const phoneLimit = zipRestoreLimitBytes({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile' });
    assert.equal(phoneLimit, 150 * 1024 * 1024);
    const chunk = 20 * 1024 * 1024;
    const jpeg = new Uint8Array(chunk);
    jpeg[0] = 0xff; jpeg[1] = 0xd8; jpeg[2] = 0xff; jpeg[3] = 0xe0;
    const photos = ['rec-big-a', 'rec-big-b', 'rec-big-c'].map((recipeId) => ({
      recipeId,
      blob: new Blob([jpeg], { type: 'image/jpeg' }),
      mimeType: 'image/jpeg',
      width: 800,
      height: 600,
      byteSize: jpeg.length,
      updatedAt: '2026-12-01T00:00:00.000Z',
    }));
    const backup = await createMediaZipBackup(state(), { photos: createMemoryPhotoStore(photos), voice: createMemoryVoiceStore() });
    assert.equal(backup.ok, true);
    if (!backup.ok) return;
    assert.ok(backup.bytes > 50 * 1024 * 1024, 'backup is over 50 MB');

    const bytes = await readFileInSlices(backup.blob);
    assert.equal(bytes.byteLength, backup.blob.size);
    assert.equal(scanMediaZipBackup(bytes, phoneLimit).ok, true);

    const dst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const restored = await restoreMediaZipBackup(bytes, state(), dst, () => true, phoneLimit);
    assert.equal(restored.ok, true);
    assert.ok(await dst.photos.get('rec-big-a'));

    const corrupt = bytes.slice();
    corrupt[Math.floor(corrupt.length / 2)] ^= 0xff;
    const badDst = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const bad = await restoreMediaZipBackup(corrupt, state(), badDst, () => true, phoneLimit);
    assert.equal(bad.ok, false);
    for (const id of ['rec-big-a', 'rec-big-b', 'rec-big-c']) assert.equal(await badDst.photos.get(id), null);
  });

  it('makes the backup panel read the chosen file in slices', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../components/MediaBackupPanel.tsx', import.meta.url), 'utf8');
    assert.match(src, /scanMediaZipBackupFromSource\(blobByteSource\(file\), limit, controller\.signal\)/);
    assert.doesNotMatch(src, /file\.arrayBuffer\(\)/);
    assert.doesNotMatch(src, /readFileInSlices\(file\)/);
    assert.match(src, /zip-check-cancel/);
  });
});
