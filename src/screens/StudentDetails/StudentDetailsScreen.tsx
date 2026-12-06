import React from 'react';
import { Alert, Linking, Text, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useData } from '../../hooks/useData';
import { useTheme } from '../../state/AppContext';
import { studentRepo } from '../../database/repositories/studentRepo';
import { BillingService } from '../../services/BillingService';
import { PaymentService } from '../../services/PaymentService';
import { dataBus } from '../../services/lifecycle';
import { useFinancialData, useFinancialScope, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { Avatar, Badge, Button, Card, Empty, ListRow, Screen, SectionHeading, TopBar, IconButton } from '../../components/ui';
import { LockedCard, Money } from '../../components/financial';
import { fmtDate, nextBillingDate, todayISO } from '../../utils/date';
import { METHOD_LABEL, receiptNo, studentCode } from '../../utils/format';

const TONE = { PAID: 'success', PARTIAL: 'warning', UNPAID: 'neutral', OVERDUE: 'error' } as const;

export default function StudentDetailsScreen({ route, navigation }: ScreenProps<'StudentDetails'>) {
  const t = useTheme();
  const { id } = route.params;
  useFinancialScope();
  const unlocked = useFinancialUnlocked();
  const { data: s } = useData(() => studentRepo.get(id), [id]);
  const fin = useFinancialData(async () => {
    const [fee, cycles, payments] = await Promise.all([studentRepo.getFee(id), BillingService.cyclesForStudent(id), PaymentService.forStudent(id)]);
    const today = todayISO();
    // Months not started yet (created by an advance payment) are not due yet.
    const outstanding = cycles.filter(c => c.start_date <= today).reduce((a, c) => a + c.fee - c.amount_paid, 0);
    const paid = payments.filter(p => !p.voided_at).reduce((a, p) => a + p.amount, 0);
    return { fee, cycles, payments, outstanding, paid };
  }, [id]);

  if (!s) return <Screen><TopBar title="Student" onBack={navigation.goBack} /></Screen>;
  const archived = !!s.archived_at;
  const next = s.status === 'ACTIVE' ? nextBillingDate(s.joining_date, s.billing_resume_from) : null;
  const f = fin.data;

  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn();
      await BillingService.sync().catch(() => {});
      dataBus.emit();
      ToastAndroid.show(msg, ToastAndroid.SHORT);
    } catch (e: any) {
      Alert.alert('Action failed', e?.message ?? String(e));
    }
  };

  const pauseResume = () => {
    if (s.status === 'ACTIVE') {
      Alert.alert('Pause student?', 'No new monthly charges will be created while paused. Existing balances and history are kept.', [
        { text: 'Cancel', style: 'cancel' },
        // Generate any cycle that already started before pausing, then pause.
        { text: 'Pause', onPress: () => run(async () => { await BillingService.sync(); await studentRepo.pause(id); }, 'Student paused') },
      ]);
    } else {
      Alert.alert('Resume billing?', 'Billing resumes on the next anniversary date from today. Paused months are not charged.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Resume', onPress: () => run(() => studentRepo.resume(id), 'Student resumed') },
      ]);
    }
  };

  const remove = async () => {
    const history = await studentRepo.hasHistory(id);
    if (history) {
      Alert.alert('Archive student?', 'The student is hidden from lists and pending SMS are cancelled. All billing, payment and SMS history is kept.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Archive', style: 'destructive', onPress: () => run(() => studentRepo.archive(id), 'Student archived') },
      ]);
    } else {
      Alert.alert('Delete student?', 'This student has no history and will be permanently deleted.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => run(async () => { await studentRepo.deletePermanently(id); navigation.goBack(); }, 'Student deleted') },
      ]);
    }
  };

  const info: [string, string, (() => void)?][] = [
    ['Student ID', studentCode(s.id)],
    ['Parent / guardian', s.parent_name || '—'],
    ['Parent mobile', s.parent_phone || '—', s.parent_phone ? () => Linking.openURL(`tel:${s.parent_phone}`) : undefined],
    ['Student mobile', s.student_phone || '—', s.student_phone ? () => Linking.openURL(`tel:${s.student_phone}`) : undefined],
    ['Joining date', fmtDate(s.joining_date)],
    ['Next billing date', archived ? '—' : next ? fmtDate(next) : `Paused since ${fmtDate(s.paused_at)}`],
    ['Address', s.address || '—'],
    ['Notes', s.notes || '—'],
    ['Reminder SMS', s.sms_reminders ? 'On' : 'Off'],
    ['Confirmation SMS', s.sms_confirmations ? 'On' : 'Off'],
  ];
  const openCycle = f?.cycles.filter(c => c.status !== 'PAID' && c.start_date <= todayISO()).slice(-1)[0];
  const today = todayISO();

  return (
    <Screen>
      <TopBar title={s.name} onBack={navigation.goBack} right={!archived ? <IconButton icon="✎" label="Edit student" onPress={() => navigation.navigate('StudentForm', { id })} /> : undefined} />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={s.name} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '800' }}>{s.name}</Text>
          <Text style={{ color: t.muted, fontSize: 11, marginTop: 3 }}>{studentCode(s.id)} · joined {fmtDate(s.joining_date)}</Text>
        </View>
        {archived ? <Badge text="ARCHIVED" /> : s.status === 'PAUSED' ? <Badge text="PAUSED" tone="warning" /> : <Badge text="ACTIVE" tone="success" />}
      </Card>

      {!archived && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Button title="＋ Record payment" style={{ flex: 1 }} onPress={() => navigation.navigate('PaymentForm', { studentId: id })} />
          <Button title={s.status === 'ACTIVE' ? 'Pause' : 'Resume'} variant="secondary" onPress={pauseResume} />
        </View>
      )}

      <SectionHeading title="Financial summary" />
      {!unlocked || !f ? (
        <LockedCard compact />
      ) : (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Fin label="Monthly fee" value={f.fee} />
            <Fin label="Outstanding" value={f.outstanding} color={f.outstanding ? t.error : t.success} />
            <Fin label="Total paid" value={f.paid} color={t.success} />
          </View>
          {(() => {
            const ahead = f.cycles.filter(c => c.start_date > today && c.status === 'PAID');
            return ahead.length ? <Text style={{ color: t.success, fontSize: 11.5, marginTop: 10 }}>Paid in advance up to {fmtDate(ahead[0].end_date)}</Text> : null;
          })()}
          {openCycle && !archived ? (
            <Button title="✓ Pay all dues" variant="secondary" full
              onPress={() => navigation.navigate('PaymentForm', { studentId: id, fullAmount: true })} />
          ) : null}
        </Card>
      )}

      <SectionHeading title="Basic information" />
      <Card>
        {info.map(([k, v, onPress]) => (
          <View key={k} style={{ flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 0.5, borderColor: t.border }}>
            <Text style={{ color: t.muted, fontSize: 11.5, width: 125 }}>{k}</Text>
            <Text onPress={onPress} style={{ color: onPress ? t.link : t.text, fontSize: 12, flex: 1 }}>{v}</Text>
          </View>
        ))}
      </Card>

      <SectionHeading title="Billing history" />
      {!unlocked || !f ? (
        <LockedCard compact />
      ) : f.cycles.length ? (
        f.cycles.map(c => {
          const st = BillingService.displayStatus(c, today);
          return (
            <ListRow key={c.id} title={`${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}`}
              lines={[<Text style={{ color: t.muted, fontSize: 10.5 }}>
                Fee <Money value={c.fee} style={{ color: t.muted, fontSize: 10.5 }} /> · paid <Money value={c.amount_paid} style={{ color: t.muted, fontSize: 10.5 }} /> · due {fmtDate(c.due_date)}
              </Text>]}
              right={<View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Badge text={st === 'PARTIAL' ? 'PARTIAL' : st} tone={TONE[st]} />
              </View>} />
          );
        })
      ) : (
        <Empty text={s.status === 'PAUSED' ? 'No billing cycles (student paused).' : 'The first billing cycle is created on the joining date.'} />
      )}

      <SectionHeading title="Payment history" />
      {!unlocked || !f ? (
        <LockedCard compact />
      ) : f.payments.length ? (
        f.payments.map(p => (
          <ListRow key={p.id} title={`${receiptNo(p.id)} · ${fmtDate(p.payment_date)}`} onPress={() => navigation.navigate('PaymentDetails', { id: p.id })}
            lines={[`${METHOD_LABEL[p.method]} · for ${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}${p.group_size > 1 ? ` · ${p.group_size} months` : ''}${p.voided_at ? ' · VOIDED' : ''}`]}
            right={<Money value={p.amount} prefix="+" style={{ color: p.voided_at ? t.muted : t.success, fontWeight: '800', textDecorationLine: p.voided_at ? 'line-through' : 'none' }} />} />
        ))
      ) : (
        <Empty text="No payments recorded yet." />
      )}

      <SectionHeading title="Manage" />
      {archived ? (
        <Button title="Restore student" variant="secondary" onPress={() => run(() => studentRepo.unarchive(id), 'Student restored')} />
      ) : (
        <Button title="Archive / delete student" variant="danger" onPress={remove} />
      )}
    </Screen>
  );
}

function Fin({ label, value, color }: { label: string; value: number; color?: string }) {
  const t = useTheme();
  return (
    <View>
      <Text style={{ color: t.muted, fontSize: 10.5 }}>{label}</Text>
      <Money value={value} style={{ color: color ?? t.text, fontSize: 16, fontWeight: '800', marginTop: 4 }} />
    </View>
  );
}
