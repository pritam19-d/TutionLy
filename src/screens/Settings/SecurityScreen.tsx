import React, { useEffect, useState } from 'react';
import { Alert, Text, ToastAndroid } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useApp } from '../../state/AppContext';
import { AuthAvailability, NativeAuth, NativeSystem } from '../../native';
import { FinancialPrivacy } from '../../services/FinancialPrivacyService';
import { Settings } from '../../database/repositories/settingsRepo';
import { Button, Card, InfoNote, Screen, SectionHeading, Segmented, SwitchRow, TopBar } from '../../components/ui';

export default function SecurityScreen({ navigation }: ScreenProps<'Security'>) {
  const { settings, saveSettings, theme: t } = useApp();
  const [avail, setAvail] = useState<AuthAvailability | null>(null);
  useEffect(() => { NativeAuth.availability().then(setAvail); }, []);

  /** Weakening security requires confirming with the device credential first. */
  const guarded = async (v: Partial<Settings>, weakening: boolean) => {
    if (weakening && avail === 'OK') {
      try {
        await NativeAuth.authenticate('Confirm security change', 'Use your phone screen lock');
      } catch {
        return;
      }
    }
    await saveSettings(v);
    if (v.fin_lock_timeout) FinancialPrivacy.lock();
    ToastAndroid.show('Security settings saved', ToastAndroid.SHORT);
  };

  return (
    <Screen>
      <TopBar title="Security & privacy" onBack={navigation.goBack} />
      {avail === 'NO_DEVICE_LOCK' && (
        <InfoNote tone="error" text="Your phone has no screen lock. Tution.ly uses the phone's own PIN, pattern, password, fingerprint or face unlock — set one up to protect your data." />
      )}
      {avail === 'NO_DEVICE_LOCK' && <Button title="Open Android security settings" variant="secondary" onPress={() => NativeSystem.openSettings('security')} />}
      <Text style={{ color: t.muted, fontSize: 11.5, lineHeight: 17, marginBottom: 6 }}>
        Both locks use Android's own authentication (BiometricPrompt with device credential). Tution.ly never sees or stores your PIN, pattern or password.
      </Text>

      <SectionHeading title="Layer A · App open lock" />
      <Card>
        <SwitchRow label="Require unlock to open Tution.ly" value={settings.app_lock_enabled === '1'}
          onChange={v => guarded({ app_lock_enabled: v ? '1' : '0' }, !v)} />
        <Segmented label="Lock again after leaving the app for" value={settings.app_lock_timeout}
          onChange={v => guarded({ app_lock_timeout: v }, Number(v) > Number(settings.app_lock_timeout))}
          options={[{ value: '0', label: 'Every time' }, { value: '30', label: '30 sec' }, { value: '60', label: '1 min' }, { value: '300', label: '5 min' }]} />
      </Card>

      <SectionHeading title="Layer B · Financial privacy lock" />
      <Card>
        <Text style={{ color: t.muted, fontSize: 11, lineHeight: 16 }}>
          Fees, balances, payments, charts, reports, receipts, exports and backups stay hidden until you authenticate again — even after the app is unlocked.
        </Text>
        <Segmented label="Financial session ends" value={settings.fin_lock_timeout}
          onChange={v => guarded({ fin_lock_timeout: v }, v !== 'leave' && (settings.fin_lock_timeout === 'leave' || Number(v) > Number(settings.fin_lock_timeout)))}
          options={[{ value: 'leave', label: 'On leaving' }, { value: '60', label: 'After 1 min' }, { value: '300', label: 'After 5 min' }]} />
        <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 8 }}>The financial session always ends when the app goes to the background.</Text>
        <Button title="Hide financial details now" variant="secondary" full onPress={() => { FinancialPrivacy.lock(); ToastAndroid.show('Financial details hidden', ToastAndroid.SHORT); }} />
      </Card>

      <SectionHeading title="Screen privacy" />
      <Card>
        <SwitchRow label="Block screenshots & recent-apps preview" sub="Uses Android FLAG_SECURE. Always applied while financial details are visible."
          value={settings.secure_screens === '1'} onChange={v => guarded({ secure_screens: v ? '1' : '0' }, !v)} />
      </Card>
      {avail !== 'NO_DEVICE_LOCK' ? null : <Text />}
    </Screen>
  );
}
