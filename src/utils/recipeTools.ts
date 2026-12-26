const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
};

const NICE_FRACTIONS: Array<[number, string]> = [
  [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'], [0.625, '⅝'], [2 / 3, '⅔'], [0.75, '¾'], [0.875, '⅞'],
];

export function formatKitchenQuantity(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const whole = Math.floor(value + 1e-6);
  const rem = value - whole;
  if (rem < 0.06) return String(whole || Number(value.toFixed(2)));
  if (rem > 0.94) return String(whole + 1);
  for (const [frac, glyph] of NICE_FRACTIONS) {
    if (Math.abs(rem - frac) < 0.045) {
      return whole > 0 ? whole + ' ' + glyph : glyph;
    }
  }
  return String(Number(value.toFixed(2)));
}

function parseLeadingNumber(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  const mixedUnicode = trimmed.match(/^(\d+)\s*([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  if (mixedUnicode) return Number(mixedUnicode[1]) + (UNICODE_FRACTIONS[mixedUnicode[2]] ?? 0);
  if (trimmed.length === 1 && UNICODE_FRACTIONS[trimmed] !== undefined) return UNICODE_FRACTIONS[trimmed];
  const mixedSlash = trimmed.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixedSlash) {
    const den = Number(mixedSlash[3]);
    return den === 0 ? null : Number(mixedSlash[1]) + Number(mixedSlash[2]) / den;
  }
  const simpleSlash = trimmed.match(/^(\d+)\/(\d+)$/);
  if (simpleSlash) {
    const den = Number(simpleSlash[2]);
    return den === 0 ? null : Number(simpleSlash[1]) / den;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

const QTY_PART = '(\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+\\s*[¼½¾⅓⅔⅛⅜⅝⅞]|[¼½¾⅓⅔⅛⅜⅝⅞]|\\d+(?:\\.\\d+)?)';
const RANGE_RE = new RegExp('^(\\s*)' + QTY_PART + '\\s*([-–])\\s*' + QTY_PART + '(\\s+.*)$');
const SINGLE_RE = new RegExp('^(\\s*)' + QTY_PART + '(\\s+.*)$');

export function scaleIngredientLine(line: string, factor: number): string {
  if (!line.trim() || factor === 1 || !Number.isFinite(factor) || factor <= 0) return line;
  const rangeMatch = line.match(RANGE_RE);
  if (rangeMatch) {
    const [, lead, lowRaw, dash, highRaw, rest] = rangeMatch;
    const low = parseLeadingNumber(lowRaw);
    const high = parseLeadingNumber(highRaw);
    if (low !== null && high !== null) {
      return lead + formatKitchenQuantity(low * factor) + dash + formatKitchenQuantity(high * factor) + rest;
    }
  }
  const singleMatch = line.match(SINGLE_RE);
  if (singleMatch) {
    const [, lead, qtyRaw, rest] = singleMatch;
    const qty = parseLeadingNumber(qtyRaw);
    if (qty !== null) {
      return lead + formatKitchenQuantity(qty * factor) + rest;
    }
  }
  return line;
}

export function formatTimer(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
}

export interface ParsedRescuedRecipe {
  title: string;
  fromRelative: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: string[];
  steps: string[];
  notes: string;
}

export function parseRescuedTextRecipe(rawText: string, defaultRelative = 'Family Text Thread'): ParsedRescuedRecipe {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return { title: 'Untitled Family Recipe', fromRelative: defaultRelative, servings: 4, prepMinutes: 15, cookMinutes: 30, ingredients: [], steps: [], notes: '' };
  }
  let title = lines[0].replace(/^#+\s*/, '').replace(/^recipe:\s*/i, '').trim();
  let fromRelative = defaultRelative;
  let servings = 4;
  let cookMinutes = 30;
  const prepMinutes = 15;
  const ingredients: string[] = [];
  const steps: string[] = [];
  const notesList: string[] = [];
  let mode: 'auto' | 'ingredients' | 'steps' = 'auto';

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const fromMatch = line.match(/^(?:from|by|sent by):\s*(.+)$/i);
    if (fromMatch) { fromRelative = fromMatch[1].trim(); continue; }
    const servesMatch = line.match(/^(?:serves|servings|yield):\s*(\d+)/i);
    if (servesMatch) { servings = Math.max(1, Number(servesMatch[1])); continue; }
    const cookMatch = line.match(/(\d+)\s*(?:min|mins|minutes)/i);
    if (cookMatch && /bake|cook|simmer|roast|oven|350|375|400|minutes|min/i.test(line)) {
      cookMinutes = Math.max(1, Number(cookMatch[1]));
    }
    if (/^ingredients:?$/i.test(line)) { mode = 'ingredients'; continue; }
    if (/^(?:steps|directions|instructions|method):?$/i.test(line)) { mode = 'steps'; continue; }
    const cleaned = line.replace(/^[-•*]\s*/, '').replace(/^\d+[.)]\s*/, '').trim();
    if (mode === 'ingredients') { ingredients.push(cleaned); }
    else if (mode === 'steps') { steps.push(cleaned); }
    else if (/^(\d+|[¼½¾⅓⅔⅛⅜⅝⅞]|pinch|dash|handful)/i.test(cleaned) && cleaned.length < 90) {
      ingredients.push(cleaned);
    } else if (/^note:/i.test(cleaned)) {
      notesList.push(cleaned.replace(/^note:\s*/i, '').trim());
    } else {
      steps.push(cleaned);
    }
  }
  if (title.length > 72) title = title.slice(0, 69) + '...';
  return {
    title, fromRelative, servings, prepMinutes, cookMinutes,
    ingredients: ingredients.length > 0 ? ingredients : ['Add ingredients from the original text'],
    steps: steps.length > 0 ? steps : ['Follow the family notes and bake until golden.'],
    notes: notesList.join(' '),
  };
}

export function generateGuestLinkToken(boxId: string, scope: 'view' | 'contribute'): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const tag = scope === 'contribute' ? 'ADD' : 'VIEW';
  return boxId.slice(0, 4).toUpperCase() + '-' + tag + '-' + rand;
}
