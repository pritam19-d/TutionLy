import React, { useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useApp } from '../../state/AppContext';
import { Backup, BackupPreview, BackupService } from '../../services/BackupService';
import { useFinancialScope } from '../../services/FinancialPrivacyService';
import { dataBus } from '../../services/lifecycle';
import { SMSService } from '../../services/SMSService';
import { NativeSystem } from '../../native';
import { Button, Card, InfoNote, Screen, SectionHeading, TopBar } from '../../components/ui';
import { FinancialGate } from '../../components/financial';
import { todayISO } from '../../utils/date';

const LABELS: Record<string, string> = { students: 'Students', billing_cycles: 'Billing cycles', payments: 'Payments', sms_events: 'SMS history', settings: 'Settings & templates' };

export default function BackupScreen({ navigation }: ScreenProps<'Backup'>) {
  const { theme: t, reloadSettings } = useApp();
  useFinancialScope();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ name: string; backup: Backup | null; preview: BackupPreview; current: Record<string, number> } | null>(null);

  const doExport = async () => {
    setBusy(true);
    try {
      const json = await BackupService.export();
      const uri = await NativeSystem.saveDocument(`TutionLy_Backup_${todayISO()}.json`, 'application/json', json, null);
      if (uri) ToastAndroid.show('Backup saved', ToastAndroid.LONG);
    } catch (e: any) {
      Alert.alert('Backup failed', e?.message);
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    try {
      const f = await NativeSystem.openDocument();
      if (!f) return;
      const { backup, preview } = BackupService.parse(f.content);
      setFile({ name: f.name, backup, preview, current: await BackupService.currentCounts() });
    } catch (e: any) {
      Alert.alert('Could not read file', e?.message);
    }
  };

  const restore = () => {
    if (!file?.backup) return;
    Alert.alert(
      'Replace all data?',
      'Everything currently in Tution.ly (students, billing, payments, SMS history, templates) will be replaced by this backup. Consider exporting a backup of the current data first. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await BackupService.restore(file.backup!);
              await reloadSettings();
              await SMSService.kick();
              dataBus.emit();
              setFile(null);
              Alert.alert('Restore complete', 'Your data has been restored. Unsent messages from the backup were not replayed.');
            } catch (e: any) {
              Alert.alert('Restore failed', `Nothing was changed. ${e?.message ?? ''}`);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <TopBar title="Backup & restore" onBack={navigation.goBack} />
      <FinancialGate autoPrompt onCancel={navigation.goBack} message="Backups contain financial records. Authenticate to continue.">
        <InfoNote text="Backups are plain JSON files saved where you choose (phone storage, SD card, USB). Nothing is uploaded. Backups never contain your phone's PIN/password or any security keys." />
        <SectionHeading title="Export" />
        <Card>
          <Text style={{ color: t.muted, fontSize: 11.5, lineHeight: 17 }}>Includes students, billing cycles, payments, SMS history, templates and settings.</Text>
          <Button title="Export backup (.json)" onPress={doExport} loading={busy} full />
        </Card>
        <SectionHeading title="Restore" />
        <Card>
          <Text style={{ color: t.muted, fontSize: 11.5, lineHeight: 17 }}>Pick a Tution.ly backup. It is validated and previewed before anything changes.</Text>
          <Button title="Choose backup file" variant="secondary" onPress={pick} full />
        </Card>
        {file && (
          <Card style={{ marginTop: 12 }}>
            <Text style={{ color: t.text, fontWeight: '700' }}>{file.name}</Text>
            {file.preview.exportedAt ? <Text style={{ color: t.muted, fontSize: 11, marginTop: 3 }}>Exported {new Date(file.preview.exportedAt).toLocaleString()}</Text> : null}
            <View style={{ marginTop: 10 }}>
              {Object.keys(LABELS).map(k => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Text style={{ color: t.muted, fontSize: 12 }}>{LABELS[k]}</Text>
                  <Text style={{ color: t.text, fontSize: 12 }}>{file.preview.counts[k] ?? 0} in file{k !== 'settings' ? ` · ${file.current[k] ?? 0} now` : ''}</Text>
                </View>
              ))}
            </View>
            {file.preview.valid ? (
              <Button title="Restore this backup" variant="danger" onPress={restore} loading={busy} full />
            ) : (
              <InfoNote tone="error" text={`This file cannot be restored:\n• ${file.preview.errors.join('\n• ')}`} />
            )}
          </Card>
        )}
      </FinancialGate>
    </Screen>
  );
}
