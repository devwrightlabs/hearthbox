// HearthBox Cloudflare Pages Worker
// - Serves built SPA via env.ASSETS with PiNet framing CSP (no X-Frame-Options)
// - Emits X-Robots-Tag: noindex, nofollow ONLY on 404 responses
// - PegPay quotes via PEGPAY Service Binding (pi-gateway); honest rateSource
// - Server-side Pi sign-in verification via GET https://api.minepi.com/v2/me

const PINET_FRAME_ANCESTORS = "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com";

// HearthBox SKUs (USD-pegged internally, always displayed in Pi only)
const PEGPAY_SKUS = {
  family_archive_pass: { name: 'Family Archive Pass', usdCents: 299 },
  heirloom_cookbook_pack: { name: 'Heirloom Cookbook Pack', usdCents: 499 },
  family_seal_stamp: { name: 'Pi-Verified Family Seal', usdCents: 50 },
};

// Reference Pi/USD rate used ONLY when the PEGPAY binding is unavailable or fails.
const REFERENCE_PI_USD = 0.05622;
const QUOTE_TTL_MS = 5 * 60 * 1000;
const PEGPAY_TIMEOUT_MS = 4500;

const SPA_ROUTES = new Set(['/', '/box', '/cookbook', '/passes', '/support']);

function normalizePath(pathname) {
  if (pathname.length > 1) return pathname.replace(/\/+$/, '');
  return pathname;
}

function isValidSpaRoute(pathname) {
  return SPA_ROUTES.has(normalizePath(pathname));
}

function withPageHeaders(res, extra = {}) {
  const headers = new Headers(res.headers);
  headers.set('content-security-policy', PINET_FRAME_ANCESTORS);
  headers.delete('x-frame-options');
  for (const [k, v] of Object.entries(extra)) {
    if (v == null) headers.delete(k);
    else headers.set(k, v);
  }
  if (res.status === 404) headers.set('x-robots-tag', 'noindex, nofollow');
  else headers.delete('x-robots-tag');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function json(data, status = 200) {
  return withPageHeaders(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  );
}

function toPositiveNumber(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Live Pi/USD rate from the PEGPAY Service Binding only.
 * rateSource is "pegpay" only when the binding actually returned a valid live price.
 */
async function getPiUsdRate(env) {
  if (env && env.PEGPAY && typeof env.PEGPAY.fetch === 'function') {
    try {
      const res = await env.PEGPAY.fetch('https://pegpay.internal/v1/dashboard/price', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(PEGPAY_TIMEOUT_MS),
      });
      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        const rate = data && typeof data === 'object' ? toPositiveNumber(data.piUsdRate ?? data.priceUsd) : null;
        if (rate) return { ratePiUsd: rate, rateSource: 'pegpay' };
      }
    } catch {
      // fall through to honest reference rate
    }
  }
  return { ratePiUsd: REFERENCE_PI_USD, rateSource: 'reference' };
}

function buildQuote(sku, rateInfo, now) {
  const product = PEGPAY_SKUS[sku];
  const piAmount = Number(((product.usdCents / 100) / rateInfo.ratePiUsd).toFixed(2));
  const suffix = Math.abs((now % 899999) + 100000).toString(36).toUpperCase();
  return {
    quoteId: 'PGQ-' + suffix,
    sku,
    name: product.name,
    piAmount,
    piFormatted: piAmount.toFixed(2) + ' PI',
    ratePiUsd: rateInfo.ratePiUsd,
    rateSource: rateInfo.rateSource,
    expiresAtMs: now + QUOTE_TTL_MS,
    attribution: 'Powered by PegPay',
    custody: 'non-custodial',
    fee: '0%',
  };
}

async function readJsonBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

async function handleAuthPi(req) {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await readJsonBody(req);
  if (body && (body.email || body.password || body.gmail)) {
    return json({ error: 'Pi-only authentication. Email/password login is not supported.' }, 400);
  }
  const accessToken = body && typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!accessToken) return json({ error: 'Missing Pi accessToken' }, 400);

  let res;
  try {
    res = await fetch('https://api.minepi.com/v2/me', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    return json({ error: 'Pi Platform verification unavailable', detail: String((err && err.message) || err) }, 502);
  }
  if (res.status === 401 || res.status === 403) {
    return json({ error: 'Invalid Pi access token' }, 401);
  }
  if (!res.ok) {
    return json({ error: 'Pi Platform verification failed', status: res.status }, 502);
  }
  const data = await res.json().catch(() => null);
  const uid = data && typeof data.uid === 'string' ? data.uid.trim() : '';
  const username = data && typeof data.username === 'string' ? data.username.trim() : '';
  if (!uid || !username) return json({ error: 'Pi Platform response missing uid or username' }, 502);
  return json({ verified: true, user: { uid, username } }, 200);
}

async function handleApi(req, url, env) {
  const p = normalizePath(url.pathname);
  const m = req.method;

  if (p === '/api/health') {
    if (m !== 'GET' && m !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
    return json({
      ok: true,
      app: 'hearthbox',
      pegpayBinding: Boolean(env && env.PEGPAY && typeof env.PEGPAY.fetch === 'function'),
      timestamp: Date.now(),
    });
  }

  if (p === '/api/pegpay/quotes') {
    if (m !== 'GET' && m !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
    const rateInfo = await getPiUsdRate(env);
    const now = Date.now();
    return json({
      quotes: Object.keys(PEGPAY_SKUS).map((sku) => buildQuote(sku, rateInfo, now)),
      rateSource: rateInfo.rateSource,
      quotedAtMs: now,
      attribution: 'Powered by PegPay',
      custody: 'non-custodial',
    });
  }

  if (p === '/api/pegpay/quote') {
    if (m !== 'GET' && m !== 'HEAD' && m !== 'POST') return json({ error: 'Method not allowed' }, 405);
    let sku = url.searchParams.get('sku') || '';
    if (m === 'POST') {
      const body = await readJsonBody(req);
      if (body && typeof body.sku === 'string') sku = body.sku;
    }
    if (!sku) sku = 'family_archive_pass';
    if (!Object.prototype.hasOwnProperty.call(PEGPAY_SKUS, sku)) {
      return json({ error: 'Unknown SKU', skus: Object.keys(PEGPAY_SKUS) }, 400);
    }
    const rateInfo = await getPiUsdRate(env);
    return json(buildQuote(sku, rateInfo, Date.now()));
  }

  if (p === '/api/auth/pi') return handleAuthPi(req);

  return json({ error: 'API route not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      return handleApi(request, url, env);
    }

    if (!env || !env.ASSETS) {
      return withPageHeaders(new Response('Not found', { status: 404 }), { 'content-type': 'text/plain; charset=utf-8' });
    }

    // Static files (anything with an extension) come straight from ASSETS.
    if (/\.[a-zA-Z0-9]{1,8}$/.test(pathname)) {
      const assetRes = await env.ASSETS.fetch(request);
      // Pages' SPA not-found handling answers missing files with index.html (200); treat that as a real 404.
      const assetType = (assetRes.headers.get('content-type') || '').toLowerCase();
      const spaFallback = assetRes.status === 200 && assetType.includes('text/html') && !/\.html?$/.test(pathname);
      if (assetRes.status === 404 || spaFallback) {
        return withPageHeaders(new Response(request.method === 'HEAD' ? null : 'Not found', { status: 404 }), {
          'content-type': 'text/plain; charset=utf-8',
        });
      }
      return withPageHeaders(assetRes);
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withPageHeaders(new Response('Method not allowed', { status: 405 }), {
        'content-type': 'text/plain; charset=utf-8',
      });
    }

    const valid = isValidSpaRoute(pathname);
    const indexRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin).toString(), { method: 'GET' }));
    const html = request.method === 'HEAD' ? null : await indexRes.text();
    return withPageHeaders(new Response(html, { status: valid ? 200 : 404 }), {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': valid ? 'public, max-age=0, must-revalidate' : 'no-store',
    });
  },
};
