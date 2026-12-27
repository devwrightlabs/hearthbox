import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_MAX_NOTES_PER_RECIPE,
  checkRecorderSupport,
  createMemoryVoiceStore,
  deleteVoiceNote,
  describeRecordingError,
  formatVoiceDuration,
  pickRecorderMimeType,
  saveVoiceNote,
  validateVoiceNote,
  voiceFileExtension,
  DEVICE_LOCAL_MEDIA_NOTICE,
} from '../utils/voiceNotes.ts';
import { buildGroceryList, groceryListToText, parseIngredientLine } from '../utils/groceryList.ts';
import { extractStepDurations, primaryStepDuration } from '../utils/stepTimers.ts';

describe('Elder voice memory notes', () => {
  it('reports unsupported browsers and insecure contexts clearly', () => {
    assert.equal(checkRecorderSupport({ hasMediaRecorder: true, hasGetUserMedia: true, isSecureContext: true }).ok, true);
    const noRecorder = checkRecorderSupport({ hasMediaRecorder: false, hasGetUserMedia: true });
    assert.equal(noRecorder.ok, false);
    assert.match((noRecorder as { reason: string }).reason, /cannot record audio/);
    const insecure = checkRecorderSupport({ hasMediaRecorder: true, hasGetUserMedia: true, isSecureContext: false });
    assert.equal(insecure.ok, false);
  });

  it('explains denied microphone permission', () => {
    assert.match(describeRecordingError({ name: 'NotAllowedError' }), /Microphone access was blocked/);
    assert.match(describeRecordingError({ name: 'NotFoundError' }), /No microphone/);
    assert.match(describeRecordingError(new Error('x')), /could not start/);
  });

  it('picks a supported mime type and formats durations up to 60s', () => {
    assert.equal(pickRecorderMimeType((t) => t === 'audio/mp4'), 'audio/mp4');
    assert.equal(pickRecorderMimeType(() => false), undefined);
    assert.equal(formatVoiceDuration(0), '0:00');
    assert.equal(formatVoiceDuration(65_000), '1:00');
    assert.equal(voiceFileExtension('audio/mp4'), 'm4a');
    assert.equal(voiceFileExtension('audio/webm;codecs=opus'), 'webm');
  });

  it('validates empty, short, and over-limit notes', () => {
    assert.equal(validateVoiceNote({ blob: new Blob([]), durationMs: 5000 }, 0).ok, false);
    assert.equal(validateVoiceNote({ blob: new Blob(['abc']), durationMs: 100 }, 0).ok, false);
    assert.equal(validateVoiceNote({ blob: new Blob(['abc']), durationMs: 5000 }, VOICE_MAX_NOTES_PER_RECIPE).ok, false);
    assert.equal(validateVoiceNote({ blob: new Blob(['abc']), durationMs: 5000 }, 1).ok, true);
  });

  it('stores, lists by recipe, and deletes voice notes', async () => {
    const store = createMemoryVoiceStore();
    const a = await saveVoiceNote({ recipeId: 'r1', prompt: 'Sunday?', author: 'Grandma', blob: new Blob(['audio'], { type: 'audio/webm' }), durationMs: 4200 }, store);
    assert.equal(a.ok, true);
    await saveVoiceNote({ recipeId: 'r2', prompt: 'Other', author: '', blob: new Blob(['audio']), durationMs: 2000 }, store);
    const list = await store.list('r1');
    assert.equal(list.length, 1);
    assert.equal(list[0].author, 'Grandma');
    await deleteVoiceNote(list[0], store);
    assert.equal((await store.list('r1')).length, 0);
    assert.equal((await store.list('r2')).length, 1);
  });

  it('backup notice says photos and voice notes stay on this device', () => {
    assert.match(DEVICE_LOCAL_MEDIA_NOTICE, /Handwritten photos and voice notes are stored only on this device/);
  });
});

describe('Grocery list from selected recipes', () => {
  const recipes = [
    { id: 'a', title: 'Cornbread', ingredients: ['1 1/2 cups yellow cornmeal', '1 tbsp baking powder', '2 eggs', '1/2 cup unsalted butter, softened'] },
    { id: 'b', title: 'Pie', ingredients: ['1 cup unsalted butter, softened', '3 eggs', '2-3 cloves garlic, thinly sliced', 'Salt to taste'] },
    { id: 'c', title: 'Other', ingredients: ['9 cups sugar'] },
  ];

  it('parses quantities, mixed numbers, ranges and units', () => {
    assert.deepEqual(parseIngredientLine('1 1/2 cups yellow cornmeal'), { quantity: 1.5, unit: 'cup', name: 'yellow cornmeal', key: 'yellow cornmeal' });
    assert.equal(parseIngredientLine('2-3 cloves garlic')?.quantity, 3);
    assert.equal(parseIngredientLine('2-3 cloves garlic')?.unit, 'clove');
    assert.equal(parseIngredientLine('Salt to taste')?.quantity, null);
  });

  it('combines matching ingredients across selected recipes only', () => {
    const list = buildGroceryList(recipes, ['a', 'b']);
    const butter = list.find((i) => i.key.includes('butter'))!;
    assert.equal(butter.amount, '1 1/2 cups');
    assert.equal(butter.recipes.length, 2);
    const eggs = list.find((i) => i.key === 'egg')!;
    assert.equal(eggs.amount, '5');
    assert.equal(list.some((i) => i.key === 'sugar'), false);
    const garlic = list.find((i) => i.key.includes('garlic'))!;
    assert.equal(garlic.amount, '3 cloves');
  });

  it('keeps check-off state and exports text', () => {
    const base = buildGroceryList(recipes, ['a']);
    const key = base[0].key;
    const list = buildGroceryList(recipes, ['a'], [key]);
    assert.equal(list.find((i) => i.key === key)?.checked, true);
    const text = groceryListToText(list);
    assert.match(text, /\[x\] /);
    assert.equal(buildGroceryList(recipes, []).length, 0);
  });
});

describe('Cook Mode step timers', () => {
  it('reads durations from step text, using the low end of ranges', () => {
    assert.equal(primaryStepDuration('Brown butter, about 4 minutes.')?.seconds, 240);
    assert.equal(primaryStepDuration('bake 22–25 minutes until golden')?.seconds, 22 * 60);
    assert.equal(primaryStepDuration('braise low for 2 hours 15 minutes')?.seconds, 2 * 3600 + 15 * 60);
    assert.equal(primaryStepDuration('final 45 seconds')?.seconds, 45);
    assert.equal(primaryStepDuration('Whisk in a large bowl.'), null);
    assert.equal(extractStepDurations('rest 10 minutes, then bake 30 minutes').length, 2);
    assert.equal(primaryStepDuration('rest 10 minutes, then bake 30 minutes')?.seconds, 1800);
  });
});
