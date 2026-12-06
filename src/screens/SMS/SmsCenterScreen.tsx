import React, { useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useData } from '../../hooks/useData';
import { useApp } from '../../state/AppContext';
import { SMSService } from '../../services/SMSService';
import { SMS_TYPE_LABEL } from '../../services/templates';
import { dataBus } from '../../services/lifecycle';
import { NativeSystem } from '../../native';
import { Avatar, Badge, Button, Card, Empty, InfoNote, ListRow, NavRow, Screen, SectionHeading, SmallAction, TopBar } from '../../components/ui';
import { fmtDateTime } from '../../utils/date';

export default function SmsCenterScreen({ navigation }: ScreenProps<'SmsCenter'>) {
  const { settings, theme: t } = useApp();
  const [running, setRunning] = useState(false);
  const { data, reload } = useData(async () => {
    const [stats, scheduled, failed, status, battery] = await Promise.all([
      SMSService.stats(), SMSService.list('PENDING', 20), SMSService.list('FAILED', 10), SMSService.status(), NativeSystem.batteryOptimized(),
    ]);
    return { stats, scheduled, failed, status, battery };
  });
  const d = data;

  const runNow = async () => {
    setRunning(true);
    await SMSService.kick();
    setRunning(false);
    dataBus.emit();
    ToastAndroid.show('Checked billing and sent any due messages', ToastAndroid.SHORT);
  };

  return (
    <Screen>
      <TopBar title="SMS centre" onBack={navigation.goBack} />
      <Text style={{ color: t.muted, fontSize: 12, marginBottom: 12 }}>Messages are sent from this phone's own SIM. No internet or SMS gateway is used.</Text>
      {d && !d.status.telephony && <InfoNote tone="error" text="This device cannot send SMS (no telephony/messaging support)." />}
      {d && !d.status.sendSms && (settings.reminders_enabled === '1' || settings.confirmations_enabled === '1') && (
        <InfoNote tone="warning" text="SMS permission is not granted, so messages will fail. Tap SMS settings to grant it." />
      )}
      {d?.battery && (settings.reminders_enabled === '1') && (
        <InfoNote tone="warning" text="Battery optimisation is on for Tution.ly. Android may delay scheduled reminders. Allow 'Unrestricted' battery use for reliable timing." />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[
          ['Total', d?.stats.total, t.text, 'ALL'],
          ['Pending', d?.stats.pending, t.warning, 'PENDING'],
          ['Sent', d?.stats.sent, t.success, 'SENT'],
          ['Failed', d?.stats.failed, t.error, 'FAILED'],
        ].map(([label, value, color, filter]: any) => (
          <Card key={label} style={{ width: '48%', flexGrow: 1 }} onPress={() => navigation.navigate('SmsHistory', { filter })} accessibilityLabel={`${label} messages`}>
            <Text style={{ color, fontSize: 22, fontWeight: '800' }}>{value ?? 0}</Text>
            <Text style={{ color: t.muted, fontSize: 11, marginTop: 3 }}>{label} messages</Text>
          </Card>
        ))}
      </View>
      <Card style={{ marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Text style={{ color: t.text, fontWeight: '700', fontSize: 12.5 }}>Automation</Text>
          <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 3 }}>
            Reminders {settings.reminders_enabled === '1' ? 'ON' : 'OFF'} · Confirmations {settings.confirmations_enabled === '1' ? 'ON' : 'OFF'}
          </Text>
          <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 2 }}>{d?.stats.scheduledReminders ?? 0} reminders scheduled · {d?.stats.delivered ?? 0} delivery reports</Text>
        </View>
        <Button small title="Run now" onPress={runNow} loading={running} />
      </Card>

      <NavRow icon="⚙" label="SMS settings & templates" sub="Enable automation, templates, recipient and SIM" onPress={() => navigation.navigate('SmsSettings')} />
      <NavRow icon="☰" label="SMS history" sub="All messages with filters" onPress={() => navigation.navigate('SmsHistory', undefined)} />

      <SectionHeading title="Scheduled & pending" />
      {d?.scheduled.length ? (
        d.scheduled.map(e => (
          <ListRow key={e.id} title={e.student_name ?? ''} left={<Avatar name={e.student_name ?? ''} label={e.type === 'REMINDER' ? '⏰' : e.type === 'WELCOME' ? '👋' : '₹'} />}
            lines={[`${SMS_TYPE_LABEL[e.type] ?? e.type} · ${fmtDateTime(e.scheduled_at)}`]}
            right={e.status === 'PENDING' ? <SmallAction title="Cancel" tone="danger" onPress={() => Alert.alert('Cancel this SMS?', 'It will not be sent.', [
              { text: 'Keep', style: 'cancel' },
              { text: 'Cancel SMS', style: 'destructive', onPress: async () => { try { await SMSService.cancel(e.id); dataBus.emit(); } catch (x: any) { Alert.alert('Error', x.message); } } },
            ])} /> : <Badge text="SENDING" tone="info" />} />
        ))
      ) : (
        <Empty text="No pending messages." icon="✉️" />
      )}

      <SectionHeading title="Failed messages" action={d?.failed.length ? 'All →' : undefined} onAction={() => navigation.navigate('SmsHistory', { filter: 'FAILED' })} />
      {d?.failed.length ? (
        d.failed.map(e => (
          <ListRow key={e.id} title={e.student_name ?? ''} lines={[`${SMS_TYPE_LABEL[e.type] ?? e.type} · ${e.failure_reason ?? 'Failed'}`]}
            right={<SmallAction title="Retry" onPress={async () => { try { await SMSService.retry(e.id); dataBus.emit(); reload(); } catch (x: any) { Alert.alert('Retry failed', x.message); } }} />} />
        ))
      ) : (
        <Empty text="No failed messages. 🎉" />
      )}
    </Screen>
  );
}
