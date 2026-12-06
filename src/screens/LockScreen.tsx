import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppLock } from '../services/AppLockService';
import { useTheme } from '../state/AppContext';
import { Button, Gradient } from '../components/ui';

/** Branded gate shown before Android device authentication (security layer A). */
export default function LockScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const unlock = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    const r = await AppLock.unlock();
    setBusy(false);
    if (r.ok && r.error === 'NO_DEVICE_LOCK') {
      Alert.alert('No screen lock set', 'Your phone has no PIN, pattern or password, so Tution.ly cannot be protected. Set a screen lock in Android Settings › Security.');
    } else if (!r.ok) setMsg(r.error ?? 'Authentication cancelled. Tap Unlock to try again.');
  }, []);

  useEffect(() => {
    const h = setTimeout(unlock, 250);
    return () => clearTimeout(h);
  }, [unlock]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 30, paddingHorizontal: 28, justifyContent: 'center' }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 78, height: 78, borderRadius: 24, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 18 }}>
          <Gradient from="#A98AFF" to="#6846DC" r={24} angle={135} />
          <Text style={{ fontSize: 40, color: '#fff' }}>✳</Text>
        </View>
        <Text style={{ color: t.text, fontSize: 30, fontWeight: '800', letterSpacing: -1 }}>
          tution<Text style={{ color: t.primary }}>.ly</Text>
        </Text>
        <Text style={{ color: t.muted, fontSize: 12, marginTop: 6, textAlign: 'center' }}>Your teaching space is locked.{'\n'}Unlock with your phone's screen lock.</Text>
      </View>
      <View style={{ marginTop: 40 }}>
        <Button title="Unlock" icon="🔓" onPress={unlock} loading={busy} />
        {msg ? <Text style={{ color: t.warning, fontSize: 11.5, textAlign: 'center', marginTop: 12 }}>{msg}</Text> : null}
      </View>
    </View>
  );
}
