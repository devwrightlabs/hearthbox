import {
  SEED_ARCHIVE_STATE,
  type FamilyBox,
  type FamilySeal,
  type GiftVoucher,
  type GuestLink,
  type HearthBoxState,
  type HeirloomRecipe,
  type MemoryCard,
  type RecipeVariation,
} from '../data/seedArchive';

const STORAGE_KEY = 'hearthbox_archive_v1';

export const FREE_RECIPE_LIMIT = 25;

export function loadArchiveState(): HearthBoxState {
  if (typeof window === 'undefined') return structuredClone(SEED_ARCHIVE_STATE);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(SEED_ARCHIVE_STATE);
    const parsed = JSON.parse(raw) as Partial<HearthBoxState>;
    if (!Array.isArray(parsed.boxes) || parsed.boxes.length === 0 || !Array.isArray(parsed.recipes)) {
      return structuredClone(SEED_ARCHIVE_STATE);
    }
    return {
      boxes: parsed.boxes,
      activeBoxId: parsed.activeBoxId || parsed.boxes[0].id,
      recipes: parsed.recipes,
      guestLinks: Array.isArray(parsed.guestLinks) ? parsed.guestLinks : [],
      unlockedSkus: Array.isArray(parsed.unlockedSkus) ? parsed.unlockedSkus : [],
      giftVouchers: Array.isArray(parsed.giftVouchers) ? parsed.giftVouchers : [],
    };
  } catch {
    return structuredClone(SEED_ARCHIVE_STATE);
  }
}

/** Save the archive. Returns false when storage refused the write (quota, private mode). */
export function saveArchiveState(state: HearthBoxState): boolean {
  if (typeof window === 'undefined') return true;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    // Storage quota exceeded — JSON export escape hatch remains available.
    return false;
  }
}

export function hasArchivePass(state: HearthBoxState): boolean {
  return (
    state.unlockedSkus.includes('family_archive_pass') ||
    state.unlockedSkus.includes('heirloom_cookbook_pack')
  );
}

export function hasCookbookPack(state: HearthBoxState): boolean {
  return state.unlockedSkus.includes('heirloom_cookbook_pack');
}

export function addRecipeToState(
  state: HearthBoxState,
  recipe: Omit<HeirloomRecipe, 'id' | 'updatedAt' | 'variations' | 'memories'>
): HearthBoxState {
  const newRecipe: HeirloomRecipe = {
    ...recipe,
    id: `rec-${Date.now().toString(36)}`,
    variations: [],
    memories: [],
    updatedAt: 'Today',
  };
  return {
    ...state,
    recipes: [newRecipe, ...state.recipes],
  };
}

export function addVariationToRecipe(
  state: HearthBoxState,
  recipeId: string,
  variation: Omit<RecipeVariation, 'id' | 'createdAt'>
): HearthBoxState {
  const entry: RecipeVariation = {
    ...variation,
    id: `var-${Date.now().toString(36)}`,
    createdAt: 'Today',
  };
  return {
    ...state,
    recipes: state.recipes.map((r) =>
      r.id === recipeId ? { ...r, variations: [entry, ...r.variations], updatedAt: 'Today' } : r
    ),
  };
}

export function addMemoryToRecipe(
  state: HearthBoxState,
  recipeId: string,
  memory: Omit<MemoryCard, 'id' | 'createdAt'>
): HearthBoxState {
  const entry: MemoryCard = {
    ...memory,
    id: `mem-${Date.now().toString(36)}`,
    createdAt: 'Today',
  };
  return {
    ...state,
    recipes: state.recipes.map((r) =>
      r.id === recipeId ? { ...r, memories: [entry, ...r.memories], updatedAt: 'Today' } : r
    ),
  };
}

export function applyFamilySealToRecipe(
  state: HearthBoxState,
  recipeId: string,
  seal: FamilySeal
): HearthBoxState {
  return {
    ...state,
    recipes: state.recipes.map((r) =>
      r.id === recipeId ? { ...r, seal, updatedAt: 'Today' } : r
    ),
  };
}

export function unlockSkuInState(
  state: HearthBoxState,
  sku: 'family_archive_pass' | 'heirloom_cookbook_pack',
  giftVoucher?: GiftVoucher
): HearthBoxState {
  const nextSkus = state.unlockedSkus.includes(sku)
    ? state.unlockedSkus
    : [...state.unlockedSkus, sku];
  return {
    ...state,
    unlockedSkus: giftVoucher ? state.unlockedSkus : nextSkus,
    giftVouchers: giftVoucher ? [giftVoucher, ...state.giftVouchers] : state.giftVouchers,
  };
}

export function addFamilyBoxToState(
  state: HearthBoxState,
  box: Omit<FamilyBox, 'id' | 'createdAt'>
): HearthBoxState {
  const newBox: FamilyBox = {
    ...box,
    id: `box-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  return {
    ...state,
    boxes: [...state.boxes, newBox],
    activeBoxId: newBox.id,
  };
}

export function addGuestLinkToState(
  state: HearthBoxState,
  link: Omit<GuestLink, 'id' | 'createdAt' | 'active'>
): HearthBoxState {
  const entry: GuestLink = {
    ...link,
    id: `gl-${Date.now().toString(36)}`,
    createdAt: 'Today',
    active: true,
  };
  return {
    ...state,
    guestLinks: [entry, ...state.guestLinks],
  };
}

export function revokeGuestLinkInState(state: HearthBoxState, linkId: string): HearthBoxState {
  return {
    ...state,
    guestLinks: state.guestLinks.map((g) => (g.id === linkId ? { ...g, active: false } : g)),
  };
}

export function serializeArchiveBackup(state: HearthBoxState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'HearthBox',
      version: 1,
      archive: state,
    },
    null,
    2
  );
}
