/**
 * Weekly grocery list built from selected family recipes.
 * Combines matching ingredients (same item + compatible unit), supports check-off,
 * and shares as plain text. Stored locally on the device.
 */

export interface GrocerySource {
  id: string;
  title: string;
  ingredients: string[];
}

export interface GroceryItem {
  key: string;
  name: string;
  /** Human readable combined amount, e.g. "2 1/2 cups" or "3 lbs + 2". Empty when no quantity. */
  amount: string;
  recipes: string[];
  checked: boolean;
}

export const GROCERY_STORAGE_KEY = 'hearthbox_grocery_v1';
export const GROCERY_MAX_RECIPES = 14;

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
};

const UNIT_ALIASES: Record<string, string> = {
  cup: 'cup', cups: 'cup', c: 'cup',
  tbsp: 'tbsp', tbsps: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tbs: 'tbsp',
  tsp: 'tsp', tsps: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  g: 'g', gram: 'g', grams: 'g',
  kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  clove: 'clove', cloves: 'clove',
  can: 'can', cans: 'can',
  pinch: 'pinch', pinches: 'pinch',
  stick: 'stick', sticks: 'stick',
  slice: 'slice', slices: 'slice',
  bunch: 'bunch', bunches: 'bunch',
  sprig: 'sprig', sprigs: 'sprig',
  head: 'head', heads: 'head',
  stalk: 'stalk', stalks: 'stalk',
  package: 'package', packages: 'package', pkg: 'package',
};

const PLURAL_UNITS: Record<string, string> = {
  cup: 'cups', tbsp: 'tbsp', tsp: 'tsp', lb: 'lbs', oz: 'oz', g: 'g', kg: 'kg', ml: 'ml', l: 'l',
  clove: 'cloves', can: 'cans', pinch: 'pinches', stick: 'sticks', slice: 'slices', bunch: 'bunches',
  sprig: 'sprigs', head: 'heads', stalk: 'stalks', package: 'packages',
};

export interface ParsedIngredient {
  quantity: number | null;
  unit: string; // canonical unit or '' for count
  name: string; // display name
  key: string; // normalized grouping key
}

function parseNumberToken(token: string): number | null {
  if (!token) return null;
  let t = token.trim();
  let total = 0;
  let matched = false;
  // unicode fraction suffix e.g. "1½"
  const last = t.charAt(t.length - 1);
  if (UNICODE_FRACTIONS[last] !== undefined) {
    total += UNICODE_FRACTIONS[last];
    t = t.slice(0, -1);
    matched = true;
    if (!t) return total;
  }
  if (/^\d+\/\d+$/.test(t)) {
    const [a, b] = t.split('/').map(Number);
    if (b > 0) return total + a / b;
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(t)) return total + Number(t);
  return matched && t === '' ? total : null;
}

function singularize(word: string): string {
  if (word.length > 3 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 4 && /(oes|ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function normalizeIngredientName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singularize)
    .join(' ')
    .trim();
}

export function parseIngredientLine(line: string): ParsedIngredient | null {
  const raw = (line || '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const tokens = raw.split(' ');
  let idx = 0;
  let quantity: number | null = null;

  const range = tokens[0].match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  const first = range ? Number(range[2]) : parseNumberToken(tokens[0]);
  if (first !== null) {
    quantity = first;
    idx = 1;
    // mixed number "1 1/2" or "2 ½"
    if (tokens[idx]) {
      const frac = parseNumberToken(tokens[idx]);
      if (frac !== null && frac < 1 && /[\/½⅓⅔¼¾⅛⅜⅝⅞]/.test(tokens[idx])) {
        quantity += frac;
        idx += 1;
      }
    }
  }

  let unit = '';
  if (quantity !== null && tokens[idx]) {
    const candidate = tokens[idx].toLowerCase().replace(/\.$/, '');
    if (UNIT_ALIASES[candidate]) {
      unit = UNIT_ALIASES[candidate];
      idx += 1;
    }
  }

  let name = tokens.slice(idx).join(' ').trim();
  // Drop leading "of" ("2 cups of flour")
  name = name.replace(/^of\s+/i, '');
  if (!name) {
    // Line was only a quantity; keep raw
    name = raw;
    quantity = null;
    unit = '';
  }
  const keyName = normalizeIngredientName(name.split(',')[0]);
  return { quantity, unit, name, key: keyName || normalizeIngredientName(name) };
}

function formatQuantity(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  const fractions: [number, string][] = [
    [1 / 8, '1/8'], [1 / 4, '1/4'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '1/2'],
    [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '3/4'], [7 / 8, '7/8'],
  ];
  for (const [f, label] of fractions) {
    if (Math.abs(frac - f) < 0.02) return (whole > 0 ? whole + ' ' : '') + label;
  }
  if (Math.abs(frac) < 0.02) return String(whole);
  return String(Math.round(value * 100) / 100);
}

function formatAmount(quantity: number, unit: string): string {
  if (!unit) return formatQuantity(quantity);
  const label = quantity > 1 ? PLURAL_UNITS[unit] ?? unit : unit;
  return formatQuantity(quantity) + ' ' + label;
}

interface Bucket {
  key: string;
  name: string;
  parts: Map<string, number>; // unit -> summed quantity
  unquantified: boolean;
  recipes: string[];
}

/** Combine ingredients across the selected recipes, merging duplicates. */
export function buildGroceryList(
  recipes: GrocerySource[],
  selectedIds: string[],
  checkedKeys: string[] = []
): GroceryItem[] {
  const selected = new Set(selectedIds);
  const buckets = new Map<string, Bucket>();
  for (const recipe of recipes) {
    if (!selected.has(recipe.id)) continue;
    for (const line of recipe.ingredients || []) {
      const parsed = parseIngredientLine(line);
      if (!parsed || !parsed.key) continue;
      let bucket = buckets.get(parsed.key);
      if (!bucket) {
        bucket = { key: parsed.key, name: parsed.name.split(',')[0].trim(), parts: new Map(), unquantified: false, recipes: [] };
        buckets.set(parsed.key, bucket);
      }
      if (parsed.quantity !== null) {
        bucket.parts.set(parsed.unit, (bucket.parts.get(parsed.unit) ?? 0) + parsed.quantity);
      } else {
        bucket.unquantified = true;
      }
      if (!bucket.recipes.includes(recipe.title)) bucket.recipes.push(recipe.title);
    }
  }
  const checked = new Set(checkedKeys);
  return [...buckets.values()]
    .map((b) => {
      const amounts = [...b.parts.entries()].map(([unit, qty]) => formatAmount(qty, unit));
      return {
        key: b.key,
        name: b.name,
        amount: amounts.join(' + '),
        recipes: b.recipes,
        checked: checked.has(b.key),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function groceryListToText(items: GroceryItem[], heading = 'HearthBox grocery list'): string {
  const lines = [heading];
  for (const item of items) {
    lines.push((item.checked ? '[x] ' : '[ ] ') + (item.amount ? item.amount + ' ' : '') + item.name);
  }
  return lines.join('\n');
}

export interface GrocerySavedState {
  selectedIds: string[];
  checkedKeys: string[];
}

export function loadGroceryState(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): GrocerySavedState {
  try {
    const raw = storage?.getItem(GROCERY_STORAGE_KEY);
    if (!raw) return { selectedIds: [], checkedKeys: [] };
    const parsed = JSON.parse(raw) as Partial<GrocerySavedState>;
    return {
      selectedIds: Array.isArray(parsed.selectedIds) ? parsed.selectedIds.filter((x) => typeof x === 'string').slice(0, GROCERY_MAX_RECIPES) : [],
      checkedKeys: Array.isArray(parsed.checkedKeys) ? parsed.checkedKeys.filter((x) => typeof x === 'string') : [],
    };
  } catch {
    return { selectedIds: [], checkedKeys: [] };
  }
}

export function saveGroceryState(state: GrocerySavedState, storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): void {
  try {
    storage?.setItem(GROCERY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}
