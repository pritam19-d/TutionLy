import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { DEFAULT_SETTINGS, Settings, settingsRepo } from '../database/repositories/settingsRepo';
import { dark, light, Theme } from '../theme';
import { setCurrencySymbol } from '../utils/format';
import { FinancialPrivacy } from '../services/FinancialPrivacyService';
import { AppLock } from '../services/AppLockService';

interface Ctx {
  settings: Settings;
  saveSettings: (v: Partial<Settings>) => Promise<void>;
  reloadSettings: () => Promise<void>;
  theme: Theme;
}
const AppCtx = createContext<Ctx>({
  settings: DEFAULT_SETTINGS as Settings,
  saveSettings: async () => {},
  reloadSettings: async () => {},
  theme: dark,
});

function apply(s: Settings) {
  setCurrencySymbol(s.currency_symbol);
  FinancialPrivacy.setPolicy(s.fin_lock_timeout);
  AppLock.configure({ enabled: s.app_lock_enabled === '1', timeoutSec: Number(s.app_lock_timeout) || 0, secureScreens: s.secure_screens === '1' });
}

export function AppProvider({ initial, children }: { initial: Settings; children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(initial);
  const scheme = useColorScheme();
  useEffect(() => apply(settings), [settings]);

  const reloadSettings = useCallback(async () => {
    setSettings(await settingsRepo.all());
  }, []);
  const saveSettings = useCallback(async (v: Partial<Settings>) => {
    await settingsRepo.set(v);
    setSettings(await settingsRepo.all());
  }, []);
  const theme = useMemo(() => {
    const m = settings.theme === 'system' ? (scheme === 'light' ? 'light' : 'dark') : settings.theme;
    return m === 'light' ? light : dark;
  }, [settings.theme, scheme]);

  return <AppCtx.Provider value={{ settings, saveSettings, reloadSettings, theme }}>{children}</AppCtx.Provider>;
}

export const useApp = () => useContext(AppCtx);
export const useTheme = () => useContext(AppCtx).theme;
export { apply as applySettings };
