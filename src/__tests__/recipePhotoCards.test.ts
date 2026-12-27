import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHOTO_MAX_EDGE,
  PHOTO_MAX_INPUT_BYTES,
  createMemoryPhotoStore,
  fitWithinMaxEdge,
  formatPhotoSize,
  loadRecipePhoto,
  removeRecipePhoto,
  resolveImageType,
  saveRecipePhotoFile,
  validatePhotoFile,
} from '../utils/recipePhotoCards.ts';

function fakeFile(type: string, size: number, name = 'card.jpg'): Blob & { name: string } {
  const blob = new Blob([new Uint8Array(size)], { type }) as Blob & { name: string };
  Object.defineProperty(blob, 'name', { value: name });
  return blob;
}

describe('Handwritten recipe photo cards', () => {
  it('accepts JPG, PNG, WebP and HEIC photos and infers type from the extension', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/jpg']) {
      assert.deepEqual(validatePhotoFile({ type, size: 1000 }), { ok: true });
    }
    assert.equal(resolveImageType({ type: '', name: 'Grandma.HEIC' }), 'image/heic');
    assert.deepEqual(validatePhotoFile({ type: '', name: 'card.png', size: 10 }), { ok: true });
  });

  it('rejects non-images, empty files, missing files, and photos over 25 MB', () => {
    assert.equal(validatePhotoFile(null).ok, false);
    assert.equal(validatePhotoFile({ type: 'application/pdf', size: 100 }).ok, false);
    assert.equal(validatePhotoFile({ type: 'text/plain', name: 'notes.txt', size: 100 }).ok, false);
    assert.equal(validatePhotoFile({ type: 'image/jpeg', size: 0 }).ok, false);
    const tooBig = validatePhotoFile({ type: 'image/jpeg', size: PHOTO_MAX_INPUT_BYTES + 1 });
    assert.equal(tooBig.ok, false);
    if (!tooBig.ok) assert.match(tooBig.reason, /25 MB/);
  });

  it('fits photos within a 1200px longest edge without upscaling', () => {
    assert.equal(PHOTO_MAX_EDGE, 1200);
    assert.deepEqual(fitWithinMaxEdge(4032, 3024), { width: 1200, height: 900 });
    assert.deepEqual(fitWithinMaxEdge(3024, 4032), { width: 900, height: 1200 });
    assert.deepEqual(fitWithinMaxEdge(800, 600), { width: 800, height: 600 });
    assert.deepEqual(fitWithinMaxEdge(2400, 2400, 600), { width: 600, height: 600 });
  });

  it('stores, replaces, loads, and removes a photo keyed by recipe ID', async () => {
    const store = createMemoryPhotoStore();
    const compress = async (file: Blob) => ({ blob: file, mimeType: file.type, width: 1200, height: 900 });

    const saved = await saveRecipePhotoFile('rec-1', fakeFile('image/jpeg', 2048), { store, compress });
    assert.equal(saved.recipeId, 'rec-1');
    assert.equal(saved.byteSize, 2048);
    assert.equal((await loadRecipePhoto('rec-1', store))?.byteSize, 2048);
    assert.equal(await loadRecipePhoto('rec-2', store), null);

    await saveRecipePhotoFile('rec-1', fakeFile('image/png', 512), { store, compress });
    await saveRecipePhotoFile('rec-2', fakeFile('image/webp', 300), { store, compress });
    assert.equal((await loadRecipePhoto('rec-1', store))?.mimeType, 'image/png');
    assert.deepEqual((await store.listIds()).sort(), ['rec-1', 'rec-2']);

    await removeRecipePhoto('rec-1', store);
    assert.equal(await loadRecipePhoto('rec-1', store), null);
    assert.equal((await loadRecipePhoto('rec-2', store))?.byteSize, 300);
  });

  it('does not persist an invalid photo', async () => {
    const store = createMemoryPhotoStore();
    await assert.rejects(
      () => saveRecipePhotoFile('rec-1', fakeFile('application/pdf', 100, 'scan.pdf'), { store }),
      /JPG, PNG, WebP, or HEIC/
    );
    await assert.rejects(() => saveRecipePhotoFile('', fakeFile('image/jpeg', 100), { store }), /missing/);
    assert.deepEqual(await store.listIds(), []);
  });

  it('formats stored photo sizes for the preview label', () => {
    assert.equal(formatPhotoSize(0), '0 KB');
    assert.equal(formatPhotoSize(300 * 1024), '300 KB');
    assert.equal(formatPhotoSize(1.5 * 1024 * 1024), '1.5 MB');
  });
});
