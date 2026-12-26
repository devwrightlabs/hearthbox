import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, Crown, HeartHandshake, Home, UtensilsCrossed } from 'lucide-react';
import { BrandMark } from './BrandMark';
import type { PiUser } from '../utils/piSdk';

interface AppShellProps {
  user: PiUser | null;
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/box', label: 'Box', icon: UtensilsCrossed },
  { to: '/cookbook', label: 'Book', icon: BookOpen },
  { to: '/passes', label: 'Passes', icon: Crown },
  { to: '/support', label: 'Support', icon: HeartHandshake },
];

export function AppShell({ user, children }: AppShellProps) {
  const { pathname } = useLocation();
  const isHome = pathname === '/';

  return (
    <div className="min-h-dvh bg-[#EFE7DB] sm:py-4">
      <div className="print-only-full mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-[#FBF7F0] text-[#2C221E] shadow-[0_10px_40px_rgba(44,34,30,0.08)] sm:min-h-[calc(100dvh-2rem)] sm:rounded-[32px] sm:border sm:border-[#E8DDD0]">
        {/* Top editorial bar */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-[#E8DDD0]/90 bg-[#FBF7F0]/95 px-4 py-3 backdrop-blur-md sm:rounded-t-[32px]">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-xl pr-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B8502A]"
          >
            <BrandMark size={34} />
            <div className="leading-tight">
              <span className="font-editorial block text-base font-bold tracking-tight text-[#2C221E]">
                HearthBox
              </span>
              <span className="block text-xs font-semibold text-[#6E5D55]">
                Family Recipe Keepsake
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            {user ? (
              <span className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4E4DA] bg-[#EEF7F1] px-3 text-xs font-bold text-[#2D5841]">
                @{user.username}
              </span>
            ) : (
              !isHome && (
                <Link
                  to="/"
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
                >
                  Pi Home
                </Link>
              )
            )}
          </div>
        </header>

        {/* Main scrollable phone canvas */}
        <main className="flex-1 px-4 pb-24 pt-4">{children}</main>

        {/* Bottom phone-native tab bar */}
        <nav
          aria-label="Primary navigation"
          className="no-print fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-[#E8DDD0] bg-[#FBF7F0]/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md sm:sticky sm:left-0 sm:translate-x-0 sm:rounded-b-[32px]"
        >
          <ul className="grid grid-cols-5 gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
              const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
              return (
                <li key={to}>
                  <Link
                    to={to}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-bold transition ${
                      active
                        ? 'bg-[#B8502A]/12 text-[#B8502A]'
                        : 'text-[#6E5D55] hover:bg-[#EFE7DB]/60 hover:text-[#2C221E]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
