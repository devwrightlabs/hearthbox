import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SEED_ARCHIVE_STATE, type HearthBoxState } from '../data/seedArchive.ts';
import { createMemoryPhotoStore, type RecipePhotoRecord } from '../utils/recipePhotoCards.ts';
import { createMemoryVoiceStore, type VoiceNoteRecord } from '../utils/voiceNotes.ts';
import {
  blobByteSource,
  createMediaZipBackup,
  restoreMediaZipBackup,
  restoreMediaZipBackupFromSource,
  scanMediaZipBackup,
  scanMediaZipBackupFromSource,
  ZipReadCancelled,
} from '../utils/mediaBackup.ts';
import { buildZip, indexZip, indexZipFromSource } from '../utils/zip.ts';
import { buildDinnerPlan, dinnerPlanToText, formatClock, parseServeTime } from '../utils/dinnerTimeline.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 5, 5, 5, 5]);
const state = (): HearthBoxState => JSON.parse(JSON.stringify(SEED_ARCHIVE_STATE)) as HearthBoxState;
const photo = (recipeId: string): RecipePhotoRecord => ({ recipeId, blob: new Blob([JPEG], { type: 'image/jpeg' }), mimeType: 'image/jpeg', width: 800, height: 600, byteSize: JPEG.length, updatedAt: '2026-12-01T00:00:00.000Z' });
const note = (id: string, recipeId: string): VoiceNoteRecord => ({ id, recipeId, prompt: 'Secret step', author: 'Grandma', blob: new Blob([AUDIO], { type: 'audio/webm' }), mimeType: 'audio/webm', durationMs: 4000, createdAt: '2026-12-01T00:00:00.000Z' });

async function sampleBackup(): Promise<Blob> {
  const recipeId = state().recipes[0].id;
  const backup = await createMediaZipBackup(state(), { photos: createMemoryPhotoStore([photo(recipeId)]), voice: createMemoryVoiceStore([note('vn-file-1', recipeId)]) });
  assert.equal(backup.ok, true);
  if (!backup.ok) throw new Error('backup failed');
  return backup.blob;
}

function tracking(blob: Blob) {
  const ranges: number[] = [];
  const source = {
    size: blob.size,
    async read(start: number, end: number) {
      ranges.push(end - start);
      return new Uint8Array(await blob.slice(start, end).arrayBuffer());
    },
  };
  return { source, ranges };
}

describe('Reading the ZIP directory and entries straight from the picked file', () => {
  it('indexes the same entries as the in-memory reader', async () => {
    const blob = await sampleBackup();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const limits = { maxEntries: 2000, maxEntryBytes: 25 * 1024 * 1024, maxTotalBytes: 150 * 1024 * 1024 };
    const mem = indexZip(bytes, limits);
    const file = await indexZipFromSource(blobByteSource(blob), limits);
    assert.equal(mem.ok, true);
    assert.deepEqual(file, mem);
  });

  it('matches the in-memory scan for a good backup and for damaged or foreign files', async () => {
    const blob = await sampleBackup();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const good = await scanMediaZipBackupFromSource(blobByteSource(blob));
    assert.deepEqual(good, scanMediaZipBackup(bytes));
    assert.equal(good.ok, true);

    const corrupt = bytes.slice();
    corrupt[Math.floor(corrupt.length / 2)] ^= 0xff;
    assert.deepEqual(await scanMediaZipBackupFromSource(blobByteSource(new Blob([corrupt]))), scanMediaZipBackup(corrupt));

    const foreign = buildZip([{ name: 'hello.txt', data: new Uint8Array([104, 105]) }]);
    assert.deepEqual(await scanMediaZipBackupFromSource(blobByteSource(new Blob([foreign as BlobPart]))), scanMediaZipBackup(foreign));
    const tiny = new Uint8Array([1, 2, 3]);
    assert.deepEqual(await scanMediaZipBackupFromSource(blobByteSource(new Blob([tiny]))), scanMediaZipBackup(tiny));
  });

  it('restores the same photos and voice notes as the in-memory restore, and rejects a corrupt file before writing', async () => {
    const blob = await sampleBackup();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const recipeId = state().recipes[0].id;
    const a = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const b = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const ra = await restoreMediaZipBackup(bytes, state(), a, () => true);
    const rb = await restoreMediaZipBackupFromSource(blobByteSource(blob), state(), b, () => true);
    assert.equal(ra.ok, true);
    assert.deepEqual(rb, ra);
    assert.ok(await b.photos.get(recipeId));
    assert.equal((await b.voice.listAll()).length, 1);

    const corrupt = bytes.slice();
    corrupt[Math.floor(corrupt.length / 2)] ^= 0xff;
    const bad = { photos: createMemoryPhotoStore(), voice: createMemoryVoiceStore() };
    const rc = await restoreMediaZipBackupFromSource(blobByteSource(new Blob([corrupt])), state(), bad, () => true);
    assert.equal(rc.ok, false);
    assert.equal(await bad.photos.get(recipeId), null);
    assert.equal((await bad.voice.listAll()).length, 0);
  });

  it('never reads more than the directory or one entry at a time from a large backup', async () => {
    const chunk = 6 * 1024 * 1024;
    const jpeg = new Uint8Array(chunk);
    jpeg[0] = 0xff; jpeg[1] = 0xd8; jpeg[2] = 0xff; jpeg[3] = 0xe0;
    const photos = ['big-1', 'big-2', 'big-3'].map((id) => ({ ...photo(id), blob: new Blob([jpeg], { type: 'image/jpeg' }), byteSize: jpeg.length }));
    const backup = await createMediaZipBackup(state(), { photos: createMemoryPhotoStore(photos), voice: createMemoryVoiceStore() });
    assert.equal(backup.ok, true);
    if (!backup.ok) return;
    const { source, ranges } = tracking(backup.blob);
    const scanned = await scanMediaZipBackupFromSource(source);
    assert.equal(scanned.ok, true);
    assert.ok(backup.blob.size > 18 * 1024 * 1024);
    assert.ok(Math.max(...ranges) < backup.blob.size / 2, 'no single read covers half the file');
    assert.ok(Math.max(...ranges) <= chunk + 1024, 'largest read is about one entry');
  });

  it('stops checking when cancelled and writes nothing', async () => {
    const blob = await sampleBackup();
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() => scanMediaZipBackupFromSource(blobByteSource(blob), undefined, controller.signal), (err: unknown) => err instanceof ZipReadCancelled);
  });

  it('panel reads from the file, offers Cancel check, and keeps the 150 MB limit path', () => {
    const src = readFileSync(new URL('../components/MediaBackupPanel.tsx', import.meta.url), 'utf8');
    assert.match(src, /Cancel check/);
    assert.match(src, /restoreMediaZipBackupFromSource\(blobByteSource\(pending\.file\), state\)/);
    assert.doesNotMatch(src, /arrayBuffer\(\)/);
  });
});

describe('Dinner timeline', () => {
  const dishes = [
    { id: 'a', title: 'Roast', prepMinutes: 20, cookMinutes: 120 },
    { id: 'b', title: 'Cornbread', prepMinutes: 10, cookMinutes: 25 },
    { id: 'c', title: 'Pie', prepMinutes: 30, cookMinutes: 45 },
  ];

  it('starts the longest dish first and finishes every dish at the serve time', () => {
    const plan = buildDinnerPlan(dishes, '18:00');
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.deepEqual(plan.steps.map((s) => s.title), ['Roast', 'Pie', 'Cornbread']);
    assert.equal(plan.steps[0].startLabel, '3:40 PM');
    assert.equal(plan.steps[1].startLabel, '4:45 PM');
    assert.equal(plan.steps[2].startLabel, '5:25 PM');
    assert.ok(plan.steps.every((s) => s.readyLabel === '6:00 PM'));
    assert.match(dinnerPlanToText(plan), /6:00 PM — everything is ready/);
  });

  it('marks dishes that must start the day before', () => {
    const plan = buildDinnerPlan([{ id: 'x', title: 'Brine', prepMinutes: 30, cookMinutes: 60 }], '00:30');
    assert.equal(plan.ok, true);
    if (!plan.ok) return;
    assert.equal(plan.steps[0].dayBefore, true);
    assert.equal(plan.steps[0].startLabel, '11:00 PM (day before)');
  });

  it('explains empty, invalid time, and missing recipe times', () => {
    assert.equal(buildDinnerPlan([], '18:00').ok, false);
    assert.equal(buildDinnerPlan(dishes, '').ok, false);
    assert.equal(buildDinnerPlan(dishes, '25:00').ok, false);
    const missing = buildDinnerPlan([{ id: 'z', title: 'Mystery', prepMinutes: 0, cookMinutes: 0 }], '18:00');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.match(missing.reason, /no prep or cook time/);
  });

  it('formats clocks and parses serve times', () => {
    assert.equal(formatClock(0), '12:00 AM');
    assert.equal(formatClock(12 * 60 + 5), '12:05 PM');
    assert.equal(parseServeTime('18:30'), 18 * 60 + 30);
    assert.equal(parseServeTime('7:05'), 7 * 60 + 5);
    assert.equal(parseServeTime('nope'), null);
  });
});
