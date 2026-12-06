import React, { useEffect, useRef, useState } from 'react';
import { AppState, StatusBar, Text, View } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme, NavigationState } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { migrate } from './database/migrations';
import { Settings, settingsRepo } from './database/repositories/settingsRepo';
import { AppProvider, applySettings, useTheme } from './state/AppContext';
import { useAppLocked } from './services/AppLockService';
import { LicenceStatus, NativeLicense, NativeSms } from './native';
import { watchSmsChanges } from './services/SMSService';
import RootNavigator from './navigation/RootNavigator';
import LockScreen from './screens/LockScreen';
import LicenceScreen from './screens/LicenceScreen';

/** Licence status, re-checked whenever the app returns to the foreground (the date may have changed). */
function useLicence() {
  const [status, setStatus] = useState<LicenceStatus | null>(null);
  const check = () => {
    NativeLicense.status().then(setStatus).catch(() => {});
  };
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', st => st === 'active' && check());
    return () => sub.remove();
  }, []);
  return { status, check };
}

function Shell() {
  const t = useTheme();
  const locked = useAppLocked();
  const licence = useLicence();
  // Navigation state survives a re-lock, but nothing behind the lock is mounted while locked.
  const navState = useRef<NavigationState | undefined>(undefined);
  const blocked = licence.status?.state !== 'OK';
  useEffect(() => {
    if (locked || blocked) return;
    let stop = watchSmsChanges();
    const sub = AppState.addEventListener('change', st => {
      stop();
      stop = st === 'active' ? watchSmsChanges() : () => {};
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [locked, blocked]);
  const navTheme = {
    ...(t.mode === 'dark' ? DarkTheme : DefaultTheme),
    colors: { ...(t.mode === 'dark' ? DarkTheme : DefaultTheme).colors, background: t.bg, card: t.card, text: t.text, border: t.border, primary: t.primary },
  };
  return (
    <>
      <StatusBar barStyle={t.mode === 'dark' ? 'light-content' : 'dark-content'} />
      {!licence.status ? null : licence.status.state !== 'OK' ? (
        <LicenceScreen status={licence.status} onRetry={licence.check} />
      ) : locked ? (
        <LockScreen />
      ) : (
        <NavigationContainer theme={navTheme} initialState={navState.current} onStateChange={s => (navState.current = s)}>
          <RootNavigator />
        </NavigationContainer>
      )}
    </>
  );
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      try {
        await migrate();
        const s = await settingsRepo.all();
        applySettings(s);
        setSettings(s);
        NativeSms.ensureScheduled().catch(() => {});
      } catch (e: any) {
        setError(e?.message ?? String(e));
      }
    })();
  }, []);
  if (error)
    return (
      <View style={{ flex: 1, backgroundColor: '#0D0B19', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: '#FF747F', fontSize: 16, fontWeight: '700' }}>Could not open the local database</Text>
        <Text style={{ color: '#9C96AD', marginTop: 8 }}>{error}</Text>
      </View>
    );
  if (!settings) return <View style={{ flex: 1, backgroundColor: '#0D0B19' }} />;
  return (
    <SafeAreaProvider>
      <AppProvider initial={settings}>
        <Shell />
      </AppProvider>
    </SafeAreaProvider>
  );
}
