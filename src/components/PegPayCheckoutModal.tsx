import { useEffect, useState } from 'react';
import { Check, Copy, Gift, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  PEGPAY_PRODUCTS,
  createGiftVoucherCode,
  createPegPayQuote,
  fetchPegPayQuote,
  isQuoteExpired,
  type PegPayQuote,
  type PegPaySku,
} from '../utils/pegpay';

interface PegPayCheckoutModalProps {
  sku: PegPaySku | null;
  defaultGift?: boolean;
  subtitle?: string;
  onClose: () => void;
  onComplete: (result: {
    sku: PegPaySku;
    piPaid: string;
    isGift: boolean;
    recipientName?: string;
    giftCode?: string;
  }) => void;
}

export function PegPayCheckoutModal({
  sku,
  defaultGift = false,
  subtitle,
  onClose,
  onComplete,
}: PegPayCheckoutModalProps) {
  const product = PEGPAY_PRODUCTS.find((p) => p.sku === sku) ?? null;
  const [isGift, setIsGift] = useState(defaultGift);
  const [recipientName, setRecipientName] = useState('');
  const [quote, setQuote] = useState<PegPayQuote | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!sku) return;
    setIsGift(defaultGift);
    setRecipientName('');
    setQuote(createPegPayQuote({ sku, isGift: defaultGift }));
    setNowMs(Date.now());
    let cancelled = false;
    fetchPegPayQuote({ sku, isGift: defaultGift }).then((serverQuote) => {
      if (!cancelled) setQuote(serverQuote);
    });
    return () => {
      cancelled = true;
    };
  }, [sku, defaultGift]);

  useEffect(() => {
    if (!sku) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sku]);

  if (!sku || !product || !quote) return null;

  const expired = isQuoteExpired(quote, nowMs);
  const secondsLeft = Math.max(0, Math.ceil((quote.expiresAtMs - nowMs) / 1000));
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  function handleRefreshQuote() {
    if (!sku) return;
    const refreshSku = sku;
    const recipientNote = recipientName.trim() || undefined;
    setQuote(createPegPayQuote({ sku: refreshSku, isGift, recipientNote }));
    setNowMs(Date.now());
    setCopied(false);
    fetchPegPayQuote({ sku: refreshSku, isGift, recipientNote }).then((serverQuote) => {
      setQuote(serverQuote);
      setNowMs(Date.now());
    });
  }

  async function handleCopyAmount() {
    if (expired || !quote) return;
    try {
      await navigator.clipboard.writeText(quote.piFormatted);
    } catch {
      // Clipboard may be restricted in headless preview
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  function handleConfirmPiPayment() {
    if (expired || !quote || !sku) return;
    setSubmitting(true);
    window.setTimeout(() => {
      const giftCode = isGift ? createGiftVoucherCode(sku) : undefined;
      onComplete({
        sku,
        piPaid: quote.piFormatted,
        isGift,
        recipientName: isGift ? recipientName.trim() || 'Family Relative' : undefined,
        giftCode,
      });
      setSubmitting(false);
    }, 350);
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-[#2C221E]/55 p-3 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pegpay-modal-title"
    >
      <div className="w-full max-w-[406px] rounded-3xl border border-[#E8DDD0] bg-[#FBF7F0] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3D6B52]/12 px-2.5 py-1 text-xs font-bold text-[#2D5841]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Powered by PegPay • 0% Platform Fee
            </span>
            <h2 id="pegpay-modal-title" className="font-editorial mt-2 text-xl font-bold text-[#2C221E]">
              {product.name}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#6E5D55]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white text-[#6E5D55] hover:text-[#2C221E]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Gift toggle for giftable passes */}
        {product.giftable && (
          <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsGift(false)}
                className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition ${
                  !isGift
                    ? 'bg-[#2C221E] text-white'
                    : 'bg-[#F5EFE6] text-[#6E5D55] hover:text-[#2C221E]'
                }`}
              >
                For My Family Box
              </button>
              <button
                type="button"
                onClick={() => setIsGift(true)}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
                  isGift
                    ? 'bg-[#B8502A] text-white'
                    : 'bg-[#F5EFE6] text-[#6E5D55] hover:text-[#2C221E]'
                }`}
              >
                <Gift className="h-4 w-4" aria-hidden="true" />
                Gift in Pi
              </button>
            </div>
            {isGift && (
              <div className="mt-3">
                <label htmlFor="gift-recipient" className="block text-xs font-bold text-[#2C221E]">
                  Who are you gifting this to?
                </label>
                <input
                  id="gift-recipient"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Mom's Kitchen or Auntie Denise"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-sm text-[#2C221E] placeholder:text-[#9A897E]"
                />
              </div>
            )}
          </div>
        )}

        {/* Pi-only live quote panel */}
        <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6E5D55]">
            <span>One-time Pi total</span>
            <span className={expired ? 'font-bold text-[#B8502A]' : 'text-[#3D6B52]'}>
              {expired
                ? 'Quote expired'
                : `Rate locked ${mins}:${String(secs).padStart(2, '0')}`}
            </span>
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-editorial text-3xl font-bold tracking-tight text-[#2C221E]">
              {quote.piFormatted}
            </p>
            {expired ? (
              <button
                type="button"
                onClick={handleRefreshQuote}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B8502A] px-3.5 text-xs font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh quote
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCopyAmount}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-xs font-bold text-[#2C221E]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#3D6B52]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy exact PI
                  </>
                )}
              </button>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#6E5D55]">
            Quote {quote.quoteId} • Non-custodial Pi payment via Public PegPay SDK. No recurring
            subscription, no wallet seed phrase ever requested.
          </p>
        </div>

        <button
          type="button"
          disabled={expired || submitting}
          onClick={handleConfirmPiPayment}
          className="mt-4 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B8502A] px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#963E1E] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          {submitting
            ? 'Confirming via PegPay...'
            : isGift
            ? `Send Gift Pass (${quote.piFormatted})`
            : `Pay ${quote.piFormatted} with Pi`}
        </button>

        <p className="mt-2.5 text-center text-xs text-[#8C7A6F]">
          Powered by PegPay • Live Pi conversion at checkout
        </p>
      </div>
    </div>
  );
}
