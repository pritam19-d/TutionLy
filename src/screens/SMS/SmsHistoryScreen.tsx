import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useData } from '../../hooks/useData';
import { useTheme } from '../../state/AppContext';
import { SmsFilter, SMSService } from '../../services/SMSService';
import { SMS_TYPE_LABEL } from '../../services/templates';
import { dataBus } from '../../services/lifecycle';
import { useFinancialScope, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { Badge, Button, Chips, Empty, ListRow, Screen, Sheet, TopBar } from '../../components/ui';
import { LockedCard } from '../../components/financial';
import { SmsEvent } from '../../types';
import { fmtDateTime } from '../../utils/date';

const TONE: Record<string, any> = { PENDING: 'neutral', SENDING: 'info', SENT: 'success', DELIVERED: 'success', FAILED: 'error', CANCELLED: 'neutral' };

export default function SmsHistoryScreen({ route, navigation }: ScreenProps<'SmsHistory'>) {
  const t = useTheme();
  useFinancialScope(); // message bodies contain amounts
  const unlocked = useFinancialUnlocked();
  const [filter, setFilter] = useState<SmsFilter>(route.params?.filter ?? 'ALL');
  const [open, setOpen] = useState<SmsEvent | null>(null);
  const [body, setBody] = useState<string>('');
  const { data } = useData(() => SMSService.list(filter), [filter]);

  const show = async (e: SmsEvent) => {
    setOpen(e);
    setBody(unlocked ? await SMSService.previewReminder(e) : '');
  };
  React.useEffect(() => {
    if (!unlocked) setBody('');
    else if (open) SMSService.previewReminder(open).then(setBody);
  }, [unlocked, open]);

  return (
    <Screen>
      <TopBar title="SMS history" onBack={navigation.goBack} />
      <Chips value={filter} onChange={setFilter} options={[
        { value: 'ALL', label: 'All' }, { value: 'REMINDER', label: 'Monthly reminders' }, { value: 'PAYMENT', label: 'Payment confirmations' }, { value: 'WELCOME', label: 'Welcome' },
        { value: 'SENT', label: 'Sent' }, { value: 'PENDING', label: 'Pending' }, { value: 'FAILED', label: 'Failed' },
      ]} />
      <View style={{ height: 10 }} />
      {data?.length ? (
        data.map(e => (
          <ListRow key={e.id} title={e.student_name ?? ''} onPress={() => show(e)}
            lines={[
              `${SMS_TYPE_LABEL[e.type] ?? e.type} · ${e.recipient ?? 'recipient set at send time'}`,
              e.status === 'PENDING' ? `Scheduled ${fmtDateTime(e.scheduled_at)}` : e.sent_at ? `Sent ${fmtDateTime(e.sent_at)}${e.sim_used ? ` · ${e.sim_used}` : ''}` : e.failure_reason ?? fmtDateTime(e.scheduled_at),
            ]}
            right={<Badge text={e.status} tone={TONE[e.status]} />} />
        ))
      ) : (
        <Empty text="No messages here yet." icon="✉️" />
      )}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title="Message">
        {open && (
          <View>
            <Text style={{ color: t.muted, fontSize: 11, lineHeight: 18 }}>
              Student: {open.student_name}{'\n'}Type: {SMS_TYPE_LABEL[open.type] ?? open.type}
              {'\n'}Recipient: {open.recipient ?? 'decided when sent'}{'\n'}SIM: {open.sim_used ?? '—'}
              {'\n'}Scheduled: {fmtDateTime(open.scheduled_at)}{'\n'}Sent: {fmtDateTime(open.sent_at)}{'\n'}Delivered: {open.delivered_at ? fmtDateTime(open.delivered_at) : 'No delivery report'}
              {'\n'}Status: {open.status}{open.failure_reason ? ` — ${open.failure_reason}` : ''}{'\n'}Attempts: {open.attempts}
              {open.cycle_id ? `\nBilling cycle #${open.cycle_id}` : ''}{open.payment_id ? `\nPayment #${open.payment_id}` : ''}
            </Text>
            {unlocked ? (
              <View style={{ backgroundColor: t.preview, padding: 13, borderRadius: 10, marginTop: 12 }}>
                <Text style={{ color: t.text, fontSize: 12, lineHeight: 20 }}>{body || '—'}</Text>
                {!open.message && body ? <Text style={{ color: t.muted, fontSize: 10, marginTop: 6 }}>Preview with current balances; final text is generated when sent.</Text> : null}
              </View>
            ) : (
              <LockedCard compact message="Message text contains amounts. Authenticate to read it." />
            )}
            {open.status === 'FAILED' && (
              <Button title="Retry sending" full onPress={async () => {
                try { await SMSService.retry(open.id); setOpen(null); dataBus.emit(); } catch (x: any) { Alert.alert('Retry failed', x.message); }
              }} />
            )}
            {open.status === 'PENDING' && (
              <Button title="Cancel this SMS" variant="danger" full onPress={async () => {
                try { await SMSService.cancel(open.id); setOpen(null); dataBus.emit(); } catch (x: any) { Alert.alert('Error', x.message); }
              }} />
            )}
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
