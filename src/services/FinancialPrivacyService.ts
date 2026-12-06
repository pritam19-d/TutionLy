import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { NativeAuth, NativePdf } from '../native';
import { dataBus } from './lifecycle';

/**
 * FinancialPrivacyGuard: a single store deciding whether financial values may be LOADED and RENDERED.
 * Financial data is never fetched while locked (useFinancialData), never put in navigation params,
 * and is dropped from component state the moment the session ends.
 *
 * Policies (setting fin_lock_timeout):
 *  - 'leave' (default): the session ends as soon as no financial screen is focused (re-entering asks again).
 *  - '<seconds>': the session lasts that long after unlocking.
 * The session always ends when the app goes to the background.
 */
type Listener = () => void;
let unlocked = false;
let policy: string = 'leave';
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
let focusedScopes = 0;
let leaveTimer: ReturnType<typeof setTimeout> | null = null;
let generation = 0;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach(l => l());

export const FinancialPrivacy = {
  isUnlocked: () => unlocked,
  generation: () => generation,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  setPolicy(p: string) {
    policy = p || 'leave';
  },
  lock() {
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
    if (!unlocked) return;
    unlocked = false;
    generation++;
    NativePdf.clearCache().catch(() => {});
    notify();
  },
  /** Prompts the Android device credential / biometric. Resolves false on cancel / failure (stays locked). */
  async unlock(): Promise<boolean> {
    if (unlocked) return true;
    try {
      const availability = await NativeAuth.availability();
      if (availability === 'NO_DEVICE_LOCK') {
        throw Object.assign(new Error('Set a screen lock (PIN, pattern or password) in Android settings to view financial details.'), { code: 'NO_DEVICE_LOCK' });
      }
      await NativeAuth.authenticate('View financial details', 'Confirm it is you with your phone screen lock');
    } catch (e: any) {
      if (e?.code === 'NO_DEVICE_LOCK') throw e;
      return false;
    }
    unlocked = true;
    generation++;
    const secs = Number(policy);
    if (policy !== 'leave' && secs > 0) {
      expiryTimer = setTimeout(() => FinancialPrivacy.lock(), secs * 1000);
    }
    notify();
    return true;
  },
  enterScope() {
    focusedScopes++;
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = null;
  },
  leaveScope() {
    focusedScopes = Math.max(0, focusedScopes - 1);
    if (focusedScopes === 0 && policy === 'leave') {
      if (leaveTimer) clearTimeout(leaveTimer);
      // Debounce: moving between two financial screens briefly passes through zero.
      leaveTimer = setTimeout(() => {
        if (focusedScopes === 0) FinancialPrivacy.lock();
      }, 600);
    }
  },
};

export function useFinancialUnlocked(): boolean {
  return useSyncExternalStore(FinancialPrivacy.subscribe, FinancialPrivacy.isUnlocked);
}

/** Marks the focused screen as part of the financial section (for the 'leave' policy). */
export function useFinancialScope() {
  useFocusEffect(
    useCallback(() => {
      FinancialPrivacy.enterScope();
      return () => FinancialPrivacy.leaveScope();
    }, []),
  );
}

/**
 * Loads financial data ONLY while unlocked; clears it immediately on lock.
 * Reloads on screen focus and whenever data changes.
 */
export function useFinancialData<T>(loader: () => Promise<T>, deps: any[] = []): { data: T | null; reload: () => void; loading: boolean } {
  const ok = useFinancialUnlocked();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => {
    if (!FinancialPrivacy.isUnlocked()) {
      setData(null);
      return;
    }
    const my = ++seq.current;
    const gen = FinancialPrivacy.generation();
    setLoading(true);
    loader()
      .then(v => {
        // Discard results if the session ended or a newer load started meanwhile.
        if (my === seq.current && gen === FinancialPrivacy.generation() && FinancialPrivacy.isUnlocked()) setData(v);
      })
      .catch(() => {})
      .finally(() => my === seq.current && setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    if (!ok) {
      seq.current++;
      setData(null);
    } else run();
  }, [ok, run]);
  useFocusEffect(useCallback(() => run(), [run]));
  useEffect(() => dataBus.on(run), [run]);
  return { data: ok ? data : null, reload: run, loading };
}
