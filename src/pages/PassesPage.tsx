import { Award, Check, Copy, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { HearthBoxState } from '../data/seedArchive';
import { formatPiOnly, PEGPAY_PRODUCTS, type PegPaySku } from '../utils/pegpay';

interface PassesPageProps {
  state: HearthBoxState;
  onOpenCheckout: (sku: PegPaySku, asGift?: boolean) => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function PassesPage({ state, onOpenCheckout, onToast }: PassesPageProps) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  async function copyVoucher(code: string) {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore in headless
    }
    setCopiedCode(code);
    onToast('success', `Gift code ${code} copied!`);
    window.setTimeout(() => setCopiedCode(null), 1800);
  }

  return (
    <div className="space-y-4">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3D6B52]/12 px-3 py-1 text-xs font-bold text-[#2D5841]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Powered by PegPay • One-Time Pi Passes
        </span>
        <h1 className="font-editorial mt-2 text-2xl font-bold text-[#2C221E]">
          Family Passes &amp; Pi Utility
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]">
          No subscriptions, no ads, no platform paywalls. Unlock once in Pi or gift a Family Box to
          your parents and cousins.
        </p>
      </div>

      {/* Product cards — Pi-only pricing display */}
      <div className="space-y-3.5">
        {PEGPAY_PRODUCTS.map((product) => {
          const isUnlocked =
            product.sku !== 'family_seal_stamp' && state.unlockedSkus.includes(product.sku);
          const piPrice = formatPiOnly(product.usdCents);

          return (
            <article
              key={product.sku}
              className={`rounded-3xl border p-4 shadow-xs ${
                product.sku === 'heirloom_cookbook_pack'
                  ? 'border-[#D9B675] bg-[#FFFDF7]'
                  : 'border-[#E8DDD0] bg-white'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block rounded-full bg-[#F5EFE6] px-2.5 py-0.5 text-xs font-bold text-[#6E5D55]">
                    {product.badge}
                  </span>
                  <h2 className="font-editorial mt-1.5 text-lg font-bold text-[#2C221E]">
                    {product.name}
                  </h2>
                </div>
                <div className="text-right">
                  <p className="font-editorial text-xl font-bold text-[#B8502A]">{piPrice}</p>
                  <p className="text-xs font-semibold text-[#8C7A6F]">One-time in Pi</p>
                </div>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-[#6E5D55]">{product.summary}</p>

              <ul className="mt-3 space-y-1.5">
                {product.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2 text-xs text-[#2C221E]">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3D6B52]" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex gap-2">
                {isUnlocked ? (
                  <div className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#EEF7F1] px-4 text-xs font-extrabold text-[#224A34]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Unlocked Forever
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenCheckout(product.sku, false)}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#B8502A] px-4 text-xs font-extrabold text-white transition hover:bg-[#963E1E]"
                  >
                    {product.sku === 'family_seal_stamp' ? (
                      <>
                        <Award className="h-4 w-4" aria-hidden="true" />
                        Stamp Seal ({piPrice})
                      </>
                    ) : (
                      <>Unlock ({piPrice})</>
                    )}
                  </button>
                )}

                {product.giftable && (
                  <button
                    type="button"
                    onClick={() => onOpenCheckout(product.sku, true)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3.5 text-xs font-bold text-[#2C221E]"
                  >
                    <Gift className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
                    Gift
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Gifted Pi Vouchers */}
      {state.giftVouchers.length > 0 && (
        <section className="rounded-3xl border border-[#D4E4DA] bg-[#EEF7F1] p-4">
          <h3 className="font-editorial text-base font-bold text-[#224A34]">
            Your Gifted Pi Family Vouchers
          </h3>
          <div className="mt-2.5 space-y-2">
            {state.giftVouchers.map((voucher) => (
              <div
                key={voucher.code}
                className="flex items-center justify-between gap-2 rounded-2xl bg-white p-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#2C221E]">
                    For {voucher.recipientName}
                  </p>
                  <p className="font-mono text-xs font-bold text-[#3D6B52]">{voucher.code}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyVoucher(voucher.code)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#D4E4DA] px-3 text-xs font-bold text-[#224A34]"
                >
                  {copiedCode === voucher.code ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Copy
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="text-center text-xs leading-relaxed text-[#8C7A6F]">
        Non-custodial Pi checkout via Public PegPay SDK • 0% PegPay fee • Live Pi conversion locked
        for 5 minutes at checkout.
      </p>
    </div>
  );
}
