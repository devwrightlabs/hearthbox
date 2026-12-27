import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatKitchenQuantity,
  formatTimer,
  generateGuestLinkToken,
  parseRescuedTextRecipe,
  scaleIngredientLine,
} from '../utils/recipeTools.ts';
import {
  createGiftVoucherCode,
  createPegPayQuote,
  createProvenanceSealHash,
  formatPiOnly,
  isQuoteExpired,
  REFERENCE_PI_USD,
  usdCentsToPi,
} from '../utils/pegpay.ts';
import { getPiInitConfig, isPiSandbox } from '../utils/piSdk.ts';
import {
  addGuestLinkToState,
  addMemoryToRecipe,
  addRecipeToState,
  addVariationToRecipe,
  applyFamilySealToRecipe,
  hasArchivePass,
  hasCookbookPack,
  revokeGuestLinkInState,
  serializeArchiveBackup,
  unlockSkuInState,
} from '../utils/archiveStore.ts';
import { SEED_ARCHIVE_STATE } from '../data/seedArchive.ts';
import {
  getScreenWakeLock,
  isScreenWakeLockSupported,
  releaseScreenWakeLock,
  requestScreenWakeLock,
  WAKE_LOCK_UNSUPPORTED_MESSAGE,
} from '../utils/screenWakeLock.ts';

describe('Recipe Scaling & Cook Mode Tools', () => {
  it('scales mixed fractions, slash fractions, unicode fractions, and ranges cleanly', () => {
    assert.equal(scaleIngredientLine('1 1/2 cups yellow cornmeal', 2), '3 cups yellow cornmeal');
    assert.equal(scaleIngredientLine('1/2 tsp freshly grated nutmeg', 1.5), '¾ tsp freshly grated nutmeg');
    assert.equal(scaleIngredientLine('½ cup brown sugar', 3), '1 ½ cup brown sugar');
    assert.equal(scaleIngredientLine('2-3 cloves garlic, sliced', 2), '4-6 cloves garlic, sliced');
    assert.equal(scaleIngredientLine('Pinch of kosher salt', 2), 'Pinch of kosher salt');
  });

  it('formats kitchen quantities and cook-mode timers accurately', () => {
    assert.equal(formatKitchenQuantity(1.25), '1 ¼');
    assert.equal(formatKitchenQuantity(0.5), '½');
    assert.equal(formatKitchenQuantity(2), '2');
    assert.equal(formatTimer(0), '00:00');
    assert.equal(formatTimer(125), '02:05');
    assert.equal(formatTimer(3600), '60:00');
  });

  it('rescues messy texted recipes into structured ingredients, steps, and relative attribution', () => {
    const raw = [
      "Nana's Peach Cobbler",
      'From: Auntie Kay',
      'Serves: 8',
      '2 cups sliced peaches',
      '1 cup flour',
      '1/2 cup brown sugar',
      'Bake at 350 for 40 minutes until bubbling and golden.',
    ].join('\n');

    const parsed = parseRescuedTextRecipe(raw);
    assert.equal(parsed.title, "Nana's Peach Cobbler");
    assert.equal(parsed.fromRelative, 'Auntie Kay');
    assert.equal(parsed.servings, 8);
    assert.equal(parsed.cookMinutes, 40);
    assert.equal(parsed.ingredients.length, 3);
    assert.equal(parsed.steps.length, 1);
  });

  it('generates scoped guest link tokens', () => {
    const viewToken = generateGuestLinkToken('box-grandma-ruth', 'view');
    const contribToken = generateGuestLinkToken('box-grandma-ruth', 'contribute');
    assert.match(viewToken, /^BOX--VIEW-[A-Z0-9]+$/);
    assert.match(contribToken, /^BOX--ADD-[A-Z0-9]+$/);
  });
});

describe('Creative Non-Custodial Pi Utility (PegPay & Pi SDK)', () => {
  it('converts USD-pegged tiers to Pi-only display using live reference rate', () => {
    assert.equal(usdCentsToPi(299, REFERENCE_PI_USD), 53.18);
    assert.equal(usdCentsToPi(499, REFERENCE_PI_USD), 88.76);
    assert.equal(formatPiOnly(299, REFERENCE_PI_USD), '53.18 PI');
    assert.equal(formatPiOnly(50, REFERENCE_PI_USD), '8.89 PI');
  });

  it('creates time-locked PegPay quotes and detects expiry', () => {
    const now = 1_766_770_000_000;
    const quote = createPegPayQuote({
      sku: 'family_archive_pass',
      nowMs: now,
      ttlMs: 300_000,
      isGift: true,
      recipientNote: "Mom's Kitchen",
    });
    assert.equal(quote.piFormatted, '53.18 PI');
    assert.equal(quote.isGift, true);
    assert.equal(isQuoteExpired(quote, now + 100_000), false);
    assert.equal(isQuoteExpired(quote, now + 300_001), true);
  });

  it('generates deterministic Pi-Verified Family Seal provenance hashes and gift vouchers', () => {
    const sealA = createProvenanceSealHash({
      recipeId: 'rec-1',
      title: 'Brown-Butter Cornbread',
      fromRelative: 'Grandma Ruth',
      signedByPiUser: '@beejayy223',
      stampedAtIso: '2026-12-26T17:00:00.000Z',
    });
    const sealB = createProvenanceSealHash({
      recipeId: 'rec-1',
      title: 'Brown-Butter Cornbread',
      fromRelative: 'Grandma Ruth',
      signedByPiUser: '@beejayy223',
      stampedAtIso: '2026-12-26T17:00:00.000Z',
    });
    assert.equal(sealA, sealB);
    assert.match(sealA, /^HB-SEAL-[0-9A-F]{8}-[0-9A-F]{4}$/);

    const voucher = createGiftVoucherCode('heirloom_cookbook_pack', 1_766_770_000_000);
    assert.match(voucher, /^HB-HEIRLOOM-[A-Z0-9]{6}$/);
  });

  it('detects Pi sandbox environment cleanly', () => {
    assert.equal(isPiSandbox({ hostname: 'sandbox.minepi.com' }), true);
    assert.equal(isPiSandbox({ hostname: 'hearthbox.pages.dev' }), false);
    assert.deepEqual(getPiInitConfig({ hostname: 'sandbox.minepi.com' }), {
      version: '2.0',
      sandbox: true,
    });
    assert.deepEqual(getPiInitConfig({ hostname: 'hearthbox.pages.dev' }), {
      version: '2.0',
    });
  });
});

describe('Archive State, Seals, Variations, Memories & Backup', () => {
  it('adds recipes, variations, elder memories, and Pi Family Seals immutably', () => {
    const s1 = addRecipeToState(SEED_ARCHIVE_STATE, {
      boxId: 'box-grandma-ruth',
      title: 'Grandpa Joe Grilled Snapper',
      category: 'Sunday Table',
      fromRelative: 'Grandpa Joe',
      eraLabel: '1988 Beach Cookout',
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 20,
      storySnippet: 'Score the skin twice and stuff with thyme.',
      ingredients: ['2 whole red snappers', '1 lime'],
      steps: ['Grill over hot coals for 10 minutes per side.'],
    });
    assert.equal(s1.recipes.length, SEED_ARCHIVE_STATE.recipes.length + 1);
    const addedId = s1.recipes[0].id;

    const s2 = addVariationToRecipe(s1, addedId, {
      author: 'Cousin Eli',
      note: 'Add scotch bonnet butter.',
    });
    assert.equal(s2.recipes[0].variations.length, 1);

    const s3 = addMemoryToRecipe(s2, addedId, {
      prompt: 'Who first taught you how to make this dish?',
      author: 'Grandpa Joe',
      story: 'My older brother taught me on the dock in Nassau.',
    });
    assert.equal(s3.recipes[0].memories.length, 1);

    const s4 = applyFamilySealToRecipe(s3, addedId, {
      sealHash: 'HB-SEAL-12345678-ABCD',
      signedByPiUser: '@beejayy223',
      fromRelative: 'Grandpa Joe',
      generationLabel: 'Verified Family Heirloom',
      stampedAtIso: '2026-12-26T17:15:00.000Z',
      piPaid: '8.89 PI',
    });
    assert.equal(s4.recipes[0].seal?.sealHash, 'HB-SEAL-12345678-ABCD');
  });

  it('tracks pass unlocks, gift vouchers, guest link revocation, and JSON backup', () => {
    assert.equal(hasArchivePass(SEED_ARCHIVE_STATE), false);
    assert.equal(hasCookbookPack(SEED_ARCHIVE_STATE), false);

    const sUnlocked = unlockSkuInState(SEED_ARCHIVE_STATE, 'heirloom_cookbook_pack');
    assert.equal(hasArchivePass(sUnlocked), true);
    assert.equal(hasCookbookPack(sUnlocked), true);

    const sGifted = unlockSkuInState(SEED_ARCHIVE_STATE, 'family_archive_pass', {
      code: 'HB-ARCHIVE-ABC123',
      sku: 'family_archive_pass',
      recipientName: "Mom's Kitchen",
      piPaid: '53.18 PI',
      createdAt: 'Today',
    });
    assert.equal(sGifted.giftVouchers.length, 1);
    assert.equal(hasArchivePass(sGifted), false); // gifting doesn't unlock self

    const sLink = addGuestLinkToState(sUnlocked, {
      boxId: 'box-grandma-ruth',
      scope: 'contribute',
      label: 'Thanksgiving Cousins',
      token: 'RUTH-ADD-9999',
    });
    const newLinkId = sLink.guestLinks[0].id;
    const sRevoked = revokeGuestLinkInState(sLink, newLinkId);
    assert.equal(sRevoked.guestLinks[0].active, false);

    const backup = JSON.parse(serializeArchiveBackup(sRevoked));
    assert.equal(backup.app, 'HearthBox');
    assert.equal(backup.archive.recipes.length, SEED_ARCHIVE_STATE.recipes.length);
  });
});

describe('Hands-Free Cook Mode screen wake lock', () => {
  it('detects support and requests a screen wake lock', async () => {
    let requested: string | null = null;
    const sentinel = {
      released: false,
      release: async () => {
        sentinel.released = true;
      },
    };
    const nav = {
      wakeLock: {
        request: async (type: 'screen') => {
          requested = type;
          return sentinel;
        },
      },
    } as unknown as Navigator;

    assert.equal(isScreenWakeLockSupported(nav), true);
    const lock = await requestScreenWakeLock(nav);
    assert.equal(requested, 'screen');
    assert.equal(lock, sentinel);
    await releaseScreenWakeLock(lock);
    assert.equal(sentinel.released, true);
  });

  it('reports unsupported browsers and explains the fallback', async () => {
    const nav = {} as Navigator;
    assert.equal(getScreenWakeLock(nav), null);
    assert.equal(isScreenWakeLockSupported(nav), false);
    assert.equal(await requestScreenWakeLock(nav), null);
    assert.match(WAKE_LOCK_UNSUPPORTED_MESSAGE, /screen timeout/i);
    assert.equal(WAKE_LOCK_UNSUPPORTED_MESSAGE.includes('\u03c0'), false);
  });
});
