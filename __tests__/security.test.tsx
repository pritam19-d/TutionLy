import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockAuthenticate = jest.fn();
const mockAvailability = jest.fn(() => Promise.resolve('OK'));
const mockSetSecure = jest.fn(() => Promise.resolve(true));
jest.mock('../src/native', () => ({
  NativeAuth: { authenticate: (...a: any[]) => mockAuthenticate(...a), availability: () => mockAvailability() },
  NativeSystem: { setSecure: (...a: any[]) => (mockSetSecure as any)(...a) },
  NativePdf: { clearCache: jest.fn(() => Promise.resolve(true)) },
}));
jest.mock('@react-navigation/native', () => {
  const R = require('react');
  return { useFocusEffect: (cb: any) => R.useEffect(cb, [cb]) };
});

import { FinancialPrivacy, useFinancialData } from '../src/services/FinancialPrivacyService';
import { AppLock } from '../src/services/AppLockService';
import { runExternal } from '../src/services/lifecycle';
import { Money } from '../src/components/financial';

jest.mock('../src/state/AppContext', () => ({ useTheme: () => require('../src/theme').dark }));

beforeEach(() => {
  jest.useFakeTimers();
  FinancialPrivacy.lock();
  FinancialPrivacy.setPolicy('leave');
  mockAuthenticate.mockReset();
  mockAvailability.mockReset().mockResolvedValue('OK');
});
afterEach(() => jest.useRealTimers());

describe('financial privacy lock (layer B)', () => {
  test('unlock only after successful device authentication', async () => {
    mockAuthenticate.mockRejectedValueOnce(Object.assign(new Error('cancel'), { code: 'CANCELLED' }));
    expect(await FinancialPrivacy.unlock()).toBe(false);
    expect(FinancialPrivacy.isUnlocked()).toBe(false);
    mockAuthenticate.mockResolvedValueOnce(true);
    expect(await FinancialPrivacy.unlock()).toBe(true);
    expect(FinancialPrivacy.isUnlocked()).toBe(true);
  });

  test('no screen lock on the phone → error, stays hidden', async () => {
    mockAvailability.mockResolvedValueOnce('NO_DEVICE_LOCK');
    await expect(FinancialPrivacy.unlock()).rejects.toThrow(/screen lock/);
    expect(FinancialPrivacy.isUnlocked()).toBe(false);
  });

  test("'leave' policy: re-locks after leaving the financial section, not when moving between financial screens", async () => {
    mockAuthenticate.mockResolvedValue(true);
    FinancialPrivacy.enterScope();
    await FinancialPrivacy.unlock();
    FinancialPrivacy.leaveScope();
    FinancialPrivacy.enterScope(); // navigated to another financial screen
    jest.advanceTimersByTime(1000);
    expect(FinancialPrivacy.isUnlocked()).toBe(true);
    FinancialPrivacy.leaveScope(); // left to a non-financial screen
    jest.advanceTimersByTime(1000);
    expect(FinancialPrivacy.isUnlocked()).toBe(false);
  });

  test('timed policy expires the session', async () => {
    mockAuthenticate.mockResolvedValue(true);
    FinancialPrivacy.setPolicy('60');
    await FinancialPrivacy.unlock();
    jest.advanceTimersByTime(59_000);
    expect(FinancialPrivacy.isUnlocked()).toBe(true);
    jest.advanceTimersByTime(2_000);
    expect(FinancialPrivacy.isUnlocked()).toBe(false);
  });

  test('Money is masked (and not exposed to accessibility) while locked', async () => {
    let tree: any;
    await act(async () => {
      tree = renderer.create(<Money value={1500} />);
    });
    let t = tree.root.findByType(Text);
    expect(t.props.children).toBe('₹ ••••');
    expect(t.props.accessibilityLabel).toBe('Hidden amount');
    mockAuthenticate.mockResolvedValue(true);
    await act(async () => {
      await FinancialPrivacy.unlock();
    });
    t = tree.root.findByType(Text);
    expect(t.props.children).toBe('₹1,500');
    await act(async () => FinancialPrivacy.lock());
    expect(tree.root.findByType(Text).props.children).toBe('₹ ••••');
  });

  test('useFinancialData never loads while locked and drops data on lock', async () => {
    const loader = jest.fn(() => Promise.resolve({ secret: 42 }));
    let seen: any = 'unset';
    function Probe() {
      seen = useFinancialData(loader).data;
      return null;
    }
    await act(async () => {
      renderer.create(<Probe />);
    });
    expect(loader).not.toHaveBeenCalled();
    expect(seen).toBeNull();
    mockAuthenticate.mockResolvedValue(true);
    await act(async () => {
      await FinancialPrivacy.unlock();
    });
    expect(loader).toHaveBeenCalled();
    expect(seen).toEqual({ secret: 42 });
    await act(async () => FinancialPrivacy.lock());
    expect(seen).toBeNull();
  });
});

describe('app open lock (layer A)', () => {
  const unlockApp = async () => {
    mockAuthenticate.mockResolvedValueOnce(true);
    expect((await AppLock.unlock()).ok).toBe(true);
  };

  test('starts locked; cancel keeps it locked; success unlocks', async () => {
    AppLock.configure({ enabled: true, timeoutSec: 0, secureScreens: true });
    AppLock.lock();
    mockAuthenticate.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'CANCELLED' }));
    expect((await AppLock.unlock()).ok).toBe(false);
    expect(AppLock.isLocked()).toBe(true);
    await unlockApp();
    expect(AppLock.isLocked()).toBe(false);
  });

  test("'every time': backgrounding re-locks the app and hides financial data", async () => {
    AppLock.configure({ enabled: true, timeoutSec: 0, secureScreens: true });
    await unlockApp();
    mockAuthenticate.mockResolvedValueOnce(true);
    await FinancialPrivacy.unlock();
    AppLock.handleAppState('background');
    expect(FinancialPrivacy.isUnlocked()).toBe(false);
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(true);
  });

  test('timeout: short absence stays unlocked, long absence locks', async () => {
    AppLock.configure({ enabled: true, timeoutSec: 30, secureScreens: true });
    await unlockApp();
    AppLock.handleAppState('background');
    jest.advanceTimersByTime(10_000);
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(false);
    AppLock.handleAppState('background');
    jest.advanceTimersByTime(31_000);
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(true);
  });

  test('system auth prompt / file picker does not count as leaving the app (bounded to 5 min)', async () => {
    AppLock.configure({ enabled: true, timeoutSec: 0, secureScreens: true });
    await unlockApp();
    let finish: () => void = () => {};
    const p = runExternal(() => new Promise<void>(r => (finish = r)));
    AppLock.handleAppState('background');
    jest.advanceTimersByTime(5_000);
    finish();
    await p;
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(false);

    const p2 = runExternal(() => new Promise<void>(r => (finish = r)));
    AppLock.handleAppState('background');
    jest.advanceTimersByTime(6 * 60_000);
    finish();
    await p2;
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(true);
  });

  test('FLAG_SECURE is applied while financial details are visible even if disabled', async () => {
    AppLock.configure({ enabled: true, timeoutSec: 0, secureScreens: false });
    expect(mockSetSecure).toHaveBeenLastCalledWith(false);
    mockAuthenticate.mockResolvedValueOnce(true);
    await FinancialPrivacy.unlock();
    expect(mockSetSecure).toHaveBeenLastCalledWith(true);
  });

  test('disabled app lock never locks', () => {
    AppLock.configure({ enabled: false, timeoutSec: 0, secureScreens: true });
    AppLock.handleAppState('background');
    AppLock.handleAppState('active');
    expect(AppLock.isLocked()).toBe(false);
  });
});
