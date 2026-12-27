/** Screen Wake Lock helpers for Hands-Free Cook Mode. */

export interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

export const WAKE_LOCK_UNSUPPORTED_MESSAGE =
  "This browser can't keep the screen awake. Raise the screen timeout in your phone settings so it won't dim mid-recipe.";

export const WAKE_LOCK_ERROR_MESSAGE =
  "Couldn't keep the screen awake. Your phone may dim — raise the screen timeout if needed.";

export const WAKE_LOCK_ACTIVE_MESSAGE = 'Screen stays awake while you cook.';

export const WAKE_LOCK_OFF_MESSAGE =
  'Screen can dim. Turn Keep Screen Awake back on anytime.';

type NavigatorWithWakeLock = Navigator & { wakeLock?: WakeLockLike };

export function getScreenWakeLock(
  nav: NavigatorWithWakeLock | undefined = typeof navigator === 'undefined'
    ? undefined
    : (navigator as NavigatorWithWakeLock),
): WakeLockLike | null {
  if (!nav?.wakeLock || typeof nav.wakeLock.request !== 'function') return null;
  return nav.wakeLock;
}

export function isScreenWakeLockSupported(nav?: NavigatorWithWakeLock): boolean {
  return getScreenWakeLock(nav) !== null;
}

export async function requestScreenWakeLock(
  nav?: NavigatorWithWakeLock,
): Promise<WakeLockSentinelLike | null> {
  const api = getScreenWakeLock(nav);
  if (!api) return null;
  return api.request('screen');
}

export async function releaseScreenWakeLock(
  sentinel: WakeLockSentinelLike | null,
): Promise<void> {
  if (!sentinel || sentinel.released) return;
  try {
    await sentinel.release();
  } catch {
    // Already released by the browser when the page was hidden.
  }
}
