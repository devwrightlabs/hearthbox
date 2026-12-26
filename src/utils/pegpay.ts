// Public PegPay SDK pattern — USD-pegged live quote, displayed in Pi only, 0% PegPay fee, strictly non-custodial.
export const REFERENCE_PI_USD = 0.05622; // Dec 26, 2026 Kraken PI/USD reference rate

export type PegPaySku =
  | 'family_archive_pass'
  | 'heirloom_cookbook_pack'
  | 'family_seal_stamp';

export interface PegPayProduct {
  sku: PegPaySku;
  name: string;
  badge: string;
  usdCents: number;
  oneTime: true;
  giftable: boolean;
  summary: string;
  highlights: string[];
}

export const PEGPAY_PRODUCTS: PegPayProduct[] = [
  {
    sku: 'family_archive_pass',
    name: 'Family Archive Pass',
    badge: 'Most Popular • One-Time',
    usdCents: 299,
    oneTime: true,
    giftable: true,
    summary: 'Unlock unlimited family recipes, up to 3 kitchen boxes, and contributor guest links — no subscription.',
    highlights: [
      'Unlimited recipes & handwritten photo cards',
      'Up to 3 shared Family Boxes (e.g., Mom’s Side, Dad’s Side, Holiday)',
      'Contributor guest links so relatives add variations without a Pi account',
      'Full-box printable PDF cookbook & 1-tap JSON backup',
    ],
  },
  {
    sku: 'heirloom_cookbook_pack',
    name: 'Heirloom Cookbook Pack',
    badge: 'Keepsake Edition • One-Time',
    usdCents: 499,
    oneTime: true,
    giftable: true,
    summary: 'Everything in Family Archive Pass plus designed editorial cookbook layouts, dedication cover, and seasonal holiday editions.',
    highlights: [
      'Everything in Family Archive Pass included forever',
      'Editorial Keepsake Cookbook cover page & family dedication',
      'Seasonal Holiday Editions (Thanksgiving, Christmas, Sunday Table)',
      'Gold-embossed Pi-Verified Family Seal layout on print cards',
    ],
  },
  {
    sku: 'family_seal_stamp',
    name: 'Pi-Verified Family Seal',
    badge: 'Heirloom Provenance',
    usdCents: 50,
    oneTime: true,
    giftable: false,
    summary: 'Permanently timestamp and sign an heirloom recipe or elder story with a Pi-verified lineage seal.',
    highlights: [
      'Records contributor @username, relative lineage & timestamp',
      'Generates a verifiable provenance fingerprint on the recipe card',
      'Prints an heirloom seal badge inside your Keepsake Cookbook',
    ],
  },
];

export interface PegPayQuote {
  quoteId: string;
  sku: PegPaySku;
  piAmount: number;
  piFormatted: string;
  ratePiUsd: number;
  expiresAtMs: number;
  memo: string;
  isGift: boolean;
  recipientNote?: string;
  /** "pegpay" only when the server's PEGPAY Service Binding returned a live price; otherwise "reference". */
  rateSource?: 'pegpay' | 'reference';
}

export function usdCentsToPi(usdCents: number, ratePiUsd = REFERENCE_PI_USD): number {
  if (usdCents <= 0 || ratePiUsd <= 0) return 0;
  return Number(((usdCents / 100) / ratePiUsd).toFixed(2));
}

export function formatPiOnly(usdCents: number, ratePiUsd = REFERENCE_PI_USD): string {
  const pi = usdCentsToPi(usdCents, ratePiUsd);
  return `${pi.toFixed(2)} PI`;
}

export function createPegPayQuote(params: {
  sku: PegPaySku;
  ratePiUsd?: number;
  nowMs?: number;
  ttlMs?: number;
  isGift?: boolean;
  recipientNote?: string;
}): PegPayQuote {
  const product = PEGPAY_PRODUCTS.find((p) => p.sku === params.sku);
  if (!product) {
    throw new Error(`Unknown PegPay SKU: ${params.sku}`);
  }
  const now = params.nowMs ?? Date.now();
  const ttl = params.ttlMs ?? 5 * 60 * 1000; // 5-minute quote lock
  const rate = params.ratePiUsd ?? REFERENCE_PI_USD;
  const piAmount = usdCentsToPi(product.usdCents, rate);
  const suffix = Math.abs((now % 899999) + 100000).toString(36).toUpperCase();

  return {
    quoteId: `PGQ-${suffix}`,
    sku: product.sku,
    piAmount,
    piFormatted: `${piAmount.toFixed(2)} PI`,
    ratePiUsd: rate,
    expiresAtMs: now + ttl,
    memo: params.isGift
      ? `HearthBox Gift: ${product.name}${params.recipientNote ? ` for ${params.recipientNote}` : ''}`
      : `HearthBox: ${product.name}`,
    isGift: Boolean(params.isGift),
    recipientNote: params.recipientNote,
  };
}

export function isQuoteExpired(quote: PegPayQuote, nowMs = Date.now()): boolean {
  return nowMs >= quote.expiresAtMs;
}

export function createProvenanceSealHash(input: {
  recipeId: string;
  title: string;
  fromRelative: string;
  signedByPiUser: string;
  stampedAtIso: string;
}): string {
  const payload = `${input.recipeId}|${input.title.trim().toLowerCase()}|${input.fromRelative.trim().toLowerCase()}|${input.signedByPiUser.trim().toLowerCase()}|${input.stampedAtIso}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `HB-SEAL-${hex1.toUpperCase()}-${hex2.slice(0, 4).toUpperCase()}`;
}

export function createGiftVoucherCode(sku: PegPaySku, nowMs = Date.now()): string {
  const prefix = sku === 'heirloom_cookbook_pack' ? 'HEIRLOOM' : 'ARCHIVE';
  const body = ((nowMs * 2654435761) >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `HB-${prefix}-${body}`;
}

/**
 * Prefer the server quote from the Pages Worker (/api/pegpay/quote), which reads the
 * PEGPAY Service Binding. Falls back to the local reference quote when the endpoint
 * is unavailable (e.g. plain `vite` dev) — labelled honestly as rateSource "reference".
 */
export async function fetchPegPayQuote(params: {
  sku: PegPaySku;
  isGift?: boolean;
  recipientNote?: string;
  timeoutMs?: number;
}): Promise<PegPayQuote> {
  const local = () => {
    const q = createPegPayQuote({
      sku: params.sku,
      isGift: params.isGift,
      recipientNote: params.recipientNote,
    });
    return { ...q, rateSource: 'reference' as const };
  };
  if (typeof fetch !== 'function') return local();
  try {
    const res = await fetch(`/api/pegpay/quote?sku=${encodeURIComponent(params.sku)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(params.timeoutMs ?? 4500),
    });
    if (!res.ok) return local();
    const data = (await res.json()) as Partial<PegPayQuote> & { rateSource?: string };
    const piAmount = typeof data.piAmount === 'number' ? data.piAmount : Number(data.piAmount);
    if (!Number.isFinite(piAmount) || piAmount <= 0) return local();
    const base = local();
    return {
      ...base,
      quoteId: typeof data.quoteId === 'string' && data.quoteId ? data.quoteId : base.quoteId,
      piAmount,
      piFormatted: `${piAmount.toFixed(2)} PI`,
      ratePiUsd:
        typeof data.ratePiUsd === 'number' && data.ratePiUsd > 0 ? data.ratePiUsd : base.ratePiUsd,
      expiresAtMs:
        typeof data.expiresAtMs === 'number' && data.expiresAtMs > Date.now()
          ? data.expiresAtMs
          : base.expiresAtMs,
      rateSource: data.rateSource === 'pegpay' ? 'pegpay' : 'reference',
    };
  } catch {
    return local();
  }
}

/** Batch quotes for all HearthBox SKUs from /api/pegpay/quotes (null when unavailable). */
export async function fetchPegPayQuotes(timeoutMs = 4500): Promise<
  { sku: PegPaySku; piAmount: number; rateSource: 'pegpay' | 'reference' }[] | null
> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/pegpay/quotes', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { quotes?: Array<Record<string, unknown>> };
    if (!Array.isArray(data.quotes)) return null;
    return data.quotes
      .filter((q) => typeof q.sku === 'string' && PEGPAY_PRODUCTS.some((p) => p.sku === q.sku))
      .map((q) => ({
        sku: q.sku as PegPaySku,
        piAmount: Number(q.piAmount),
        rateSource: q.rateSource === 'pegpay' ? ('pegpay' as const) : ('reference' as const),
      }));
  } catch {
    return null;
  }
}
