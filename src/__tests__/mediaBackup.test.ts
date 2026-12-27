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
