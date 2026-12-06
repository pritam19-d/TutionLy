import React, { useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { LICENCE_TITLE, LicenceStatus } from '../services/LicenseService';
import { BackupService } from '../services/BackupService';
import { NativeAuth, NativeSystem } from '../native';
import { todayISO } from '../utils/date';
import { Button, Card, Screen } from '../components/ui';
import ContactButtons from '../components/ContactButtons';

/** Shown instead of the whole app when the licence is not usable. Nothing else (data, navigation) is mounted. */
export default function LicenceScreen({ status, onRetry }: { status: LicenceStatus; onRetry: () => void }) {
  const { theme: t, settings } = useApp();
  const [busy, setBusy] = useState(false);
  if (status.state === 'OK') return null;
  const info = LICENCE_TITLE[status.state];

  // The teacher may always take their own data out (phone lock required), but cannot use the app.
  const exportBackup = async () => {
    setBusy(true);
    try {
      const ok = await NativeAuth.authenticate('Export backup', 'Confirm it is you with your phone screen lock');
      if (!ok) return;
      const uri = await NativeSystem.saveDocument(`TutionLy_Backup_${todayISO()}.json`, 'application/json', await BackupService.export(), null);
      if (uri) ToastAndroid.show('Backup saved', ToastAndroid.LONG);
    } catch (e: any) {
      Alert.alert('Backup failed', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: 40 }}>
        <Text style={{ fontSize: 46 }}>{status.state === 'CLOCK_BACK' ? '🕒' : '🔒'}</Text>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '800', marginTop: 12, textAlign: 'center' }}>{info.title}</Text>
        <Text style={{ color: t.muted, fontSize: 13, marginTop: 10, lineHeight: 20, textAlign: 'center' }}>{info.body(status)}</Text>
      </View>
      {status.state === 'CLOCK_BACK' ? (
        <Button title="Open date & time settings" onPress={() => NativeSystem.openSettings('date')} full />
      ) : (
        <Card style={{ marginTop: 22 }}>
          <Text style={{ color: t.text, fontWeight: '700' }}>Contact the developer to renew</Text>
          <ContactButtons status={status} teacher={settings.teacher_name} centre={settings.center_name} />
        </Card>
      )}
      <Button title="Check again" variant="secondary" onPress={onRetry} full />
      {status.state !== 'CLOCK_BACK' ? (
        <Button title="💾  Export backup of my data" variant="secondary" onPress={exportBackup} loading={busy} full />
      ) : null}
    </Screen>
  );
}
