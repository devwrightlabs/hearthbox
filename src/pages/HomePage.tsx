import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Gift,
  MessageCircleHeart,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react';
import { ErrorBanner } from '../components/StateViews';
import { signInWithPi, type PiUser } from '../utils/piSdk';

interface HomePageProps {
  user: PiUser | null;
  onSignedIn: (user: PiUser) => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

const FEATURES = [
  {
    icon: Timer,
    title: 'Text Rescue & Hands-Free Cook Mode',
    desc: 'Paste messy texted recipes, scale ingredients cleanly (1 ½ cups), and cook with big text and a built-in step timer.',
  },
  {
    icon: MessageCircleHeart,
    title: '1-Tap Elder Memory Prompts',
    desc: 'Warm 2-sentence prompts instead of email homework — plus Signed Guest Links so Grandma adds notes without an account.',
  },
  {
    icon: Award,
    title: 'Pi-Stamped Family Seals',
    desc: 'Timestamp heirloom recipes with a Pi-verified lineage seal so future generations know who passed it down and when.',
  },
  {
    icon: Gift,
    title: 'Gifted Pi Passes — Zero Subscriptions',
    desc: 'Unlock or gift a Family Archive Pass once in Pi via PegPay. No ads, no recurring fees, and 1-tap printable cookbooks.',
  },
];

export function HomePage({ user, onSignedIn, onToast }: HomePageProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  async function handlePiSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await signInWithPi();
      onSignedIn(res.user);
      onToast('success', `Welcome home, @${res.user.username}`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Open HearthBox inside Pi Browser to sign in with Pi.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Editorial Problem-First Hero */}
      <section className="relative overflow-hidden rounded-[28px] border border-[#E8DDD0] bg-[#2C221E] px-5 py-6 text-[#FBF7F0] shadow-md">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#B8502A]/35 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-14 -left-10 h-36 w-36 rounded-full bg-[#C48B28]/25 blur-2xl"
        />

        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-bold text-[#F3C969]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Built for Pi Browser • Zero Subscriptions
          </span>

          <h1 className="font-editorial mt-3.5 text-[28px] font-bold leading-[1.15] tracking-tight text-white">
            Rescue family recipes before the next phone upgrade erases them.
          </h1>

          <p className="mt-3 text-sm leading-relaxed text-[#E9DFD3]">
            Grandma’s cornbread shouldn’t live in a buried group chat or vanish behind a
            subscription paywall. Keep every dish, variation, and elder story in one warm family
            box—and print a Keepsake Cookbook anytime.
          </p>

          {/* SINGLE "Sign in with Pi" button on the homepage */}
          <div className="mt-5 flex flex-col gap-2.5">
            {user ? (
              <Link
                to="/box"
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B8502A] px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#963E1E]"
              >
                Open Your Family Box (@{user.username})
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={handlePiSignIn}
                className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B8502A] px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#963E1E] disabled:opacity-60"
              >
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                {signingIn ? 'Connecting Pi Browser...' : 'Sign in with Pi'}
              </button>
            )}

            <Link
              to="/box"
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-2xl border border-white/20 bg-white/8 px-4 text-sm font-bold text-[#FBF7F0] transition hover:bg-white/14"
            >
              Preview Grandma Ruth’s Kitchen
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {authError && (
        <ErrorBanner
          message={`${authError} You can still explore Grandma Ruth’s Kitchen in preview mode right now.`}
          onDismiss={() => setAuthError(null)}
        />
      )}

      {/* Why Families Switch */}
      <section className="space-y-3" aria-labelledby="why-hearthbox">
        <div className="flex items-center justify-between">
          <h2 id="why-hearthbox" className="font-editorial text-xl font-bold text-[#2C221E]">
            Made for real family kitchens
          </h2>
          <span className="text-xs font-bold uppercase tracking-wider text-[#8C7A6F]">
            Pi-Native Utility
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <article
              key={title}
              className="flex items-start gap-3.5 rounded-2xl border border-[#E8DDD0] bg-white p-4 shadow-[0_2px_10px_rgba(44,34,30,0.03)]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#B8502A]/10 text-[#B8502A]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#2C221E]">{title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]">{desc}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Quick Keepsake Preview Callout */}
      <section className="rounded-3xl border border-[#E8DDD0] bg-[#FFFDF9] p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#3D6B52]">
              No Lock-In • Export Anytime
            </p>
            <h3 className="font-editorial mt-1 text-lg font-bold text-[#2C221E]">
              Instant Printable Keepsake Cookbook
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]">
              Preview your family’s cover page, dedication, elder stories, and Pi-Verified Family
              Seals—ready to print or save as PDF.
            </p>
          </div>
          <BookOpen className="h-9 w-9 shrink-0 text-[#C48B28]" aria-hidden="true" />
        </div>
        <div className="mt-3 flex gap-2">
          <Link
            to="/cookbook"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#2C221E] px-4 text-xs font-bold text-white"
          >
            Preview Cookbook
          </Link>
          <Link
            to="/passes"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[#E8DDD0] bg-white px-4 text-xs font-bold text-[#2C221E]"
          >
            View Pi Passes
          </Link>
        </div>
      </section>

      <footer className="pb-2 text-center text-xs leading-relaxed text-[#8C7A6F]">
        Independent Pi ecosystem app by DevWright Labs • Non-custodial • Powered by PegPay
      </footer>
    </div>
  );
}
