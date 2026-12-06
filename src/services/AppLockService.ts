import { useSyncExternalStore } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { NativeAuth, NativeSystem } from '../native';
import { FinancialPrivacy } from './FinancialPrivacyService';
import { clearAwaitingReturn, EXTERNAL_MAX_MS, isExternalActive } from './lifecycle';

/**
 * App-open lock (security layer A). Independent from the financial lock (layer B).
 * The UI tree behind the lock is not mounted while locked, so nothing can be navigated to or read.
 */
type L = () => void;
let locked = true;
let enabled = true;
let timeoutSec = 0;
let backgroundAt: number | null = null;
let backgroundWasExternal = false;
let secureAlways = true;
const listeners = new Set<L>();
const notify = () => listeners.forEach(l => l());

function applySecureFlag() {
  NativeSystem.setSecure(secureAlways || FinancialPrivacy.isUnlocked()).catch(() => {});
}
FinancialPrivacy.subscribe(applySecureFlag);

export const AppLock = {
  isLocked: () => locked && enabled,
  subscribe(l: L) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  configure(opts: { enabled: boolean; timeoutSec: number; secureScreens: boolean }) {
    enabled = opts.enabled;
    timeoutSec = opts.timeoutSec;
    secureAlways = opts.secureScreens;
    applySecureFlag();
    notify();
  },
  lock() {
    locked = true;
    notify();
  },
  async unlock(): Promise<{ ok: boolean; error?: string }> {
    try {
      const a = await NativeAuth.availability();
      if (a === 'NO_DEVICE_LOCK') {
        // Nothing to authenticate against: allow access but tell the teacher to set a screen lock.
        locked = false;
        notify();
        return { ok: true, error: 'NO_DEVICE_LOCK' };
      }
      await NativeAuth.authenticate('Unlock Tution.ly', 'Use your phone screen lock');
      locked = false;
      notify();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.code === 'LOCKOUT' ? 'Too many attempts. Try again later.' : e?.code === 'CANCELLED' ? undefined : e?.message };
    }
  },
  handleAppState(state: AppStateStatus) {
    if (state === 'background' || state === 'inactive') {
      const external = isExternalActive();
      if (!external) FinancialPrivacy.lock(); // financial data hides immediately on real backgrounding
      if (backgroundAt === null) {
        backgroundAt = Date.now();
        backgroundWasExternal = external;
      }
    } else if (state === 'active') {
      clearAwaitingReturn();
      if (backgroundAt !== null) {
        const away = Date.now() - backgroundAt;
        const limitMs = backgroundWasExternal ? Math.max(EXTERNAL_MAX_MS, timeoutSec * 1000) : timeoutSec * 1000;
        if (backgroundWasExternal && away >= EXTERNAL_MAX_MS) FinancialPrivacy.lock();
        if (enabled && away >= limitMs) {
          locked = true;
          FinancialPrivacy.lock();
          notify();
        }
      }
      backgroundAt = null;
      backgroundWasExternal = false;
    }
  },
};

AppState.addEventListener('change', s => AppLock.handleAppState(s));

export function useAppLocked() {
  return useSyncExternalStore(AppLock.subscribe, AppLock.isLocked);
}
