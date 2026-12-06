import React, { useState } from 'react';
import { Alert, Text, TextInput, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../state/AppContext';
import { PaymentService } from '../../services/PaymentService';
import { SMSService } from '../../services/SMSService';
import { dataBus } from '../../services/lifecycle';
import { useFinancialData, useFinancialScope } from '../../services/FinancialPrivacyService';
import { Badge, Button, Card, Screen, Sheet, TopBar } from '../../components/ui';
import { FinancialGate, Money } from '../../components/financial';
import { fmtDate, fmtDateTime } from '../../utils/date';
import { METHOD_LABEL, receiptNo } from '../../utils/format';

export default function PaymentDetailsScreen({ route, navigation }: ScreenProps<'PaymentDetails'>) {
  const t = useTheme();
  const { id } = route.params;
  useFinancialScope();
  const { data: p, reload } = useFinancialData(() => PaymentService.details(id), [id]);
  const [voidOpen, setVoidOpen] = useState(false);
  const [reason, setReason] = useState('');

  const doVoid = async () => {
    try {
      await PaymentService.void(id, reason);
      setVoidOpen(false);
      dataBus.emit();
      ToastAndroid.show('Payment voided', ToastAndroid.SHORT);
    } catch (e: any) {
      Alert.alert('Could not void', e?.message);
    }
  };

  const remaining = p ? Math.max(0, p.fee - p.paid_before - p.amount) : 0;
  const multi = !!p && (p.group_months ?? 0) > 1;
  const rows: [string, React.ReactNode][] = p
    ? [
        ['Receipt no.', receiptNo(p.id)],
        ['Student', p.student_name],
        ['Parent', p.parent_name || '—'],
        ['Payment date', fmtDate(p.payment_date)],
        ['Method', METHOD_LABEL[p.method]],
        ...(multi ? [
          ['Covers', `${p.group_months} months`] as [string, string],
          ['Total received', <Money value={p.group_total ?? 0} style={{ color: t.text, fontSize: 12 }} />] as [string, React.ReactNode],
          ['Period', `${fmtDate(p.group_start)} – ${fmtDate(p.group_end)}`] as [string, string],
        ] : []),
        ...(multi ? [] : [['Billing period', `${fmtDate(p.start_date)} – ${fmtDate(p.end_date)}`] as [string, string]]),
        ['Monthly fee', <Money value={p.fee} style={{ color: t.text, fontSize: 12 }} />],
        ...(multi
          ? [['Still due (last month)', <Money value={p.group_last_balance ?? 0} style={{ color: t.text, fontSize: 12 }} />] as [string, React.ReactNode]]
          : [
              ['Balance after this payment', <Money value={remaining} style={{ color: t.text, fontSize: 12 }} />] as [string, React.ReactNode],
              ['Cycle balance now', <Money value={p.fee - p.amount_paid} style={{ color: t.text, fontSize: 12 }} />] as [string, React.ReactNode],
            ]),
        ['Notes', p.notes || '—'],
        ['Recorded', fmtDateTime(p.created_at)],
        ...(p.updated_at !== p.created_at ? [['Last corrected', fmtDateTime(p.updated_at)] as [string, string]] : []),
        ...(p.voided_at ? [['Voided', `${fmtDateTime(p.voided_at)} · ${p.void_reason ?? ''}`] as [string, string]] : []),
      ]
    : [];

  return (
    <Screen>
      <TopBar title="Payment details" onBack={navigation.goBack} />
      <FinancialGate autoPrompt onCancel={navigation.goBack}>
        {p && (
          <>
            <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
              <Text style={{ color: t.muted, fontSize: 11 }}>{p.voided_at ? 'VOIDED PAYMENT' : 'AMOUNT RECEIVED'}</Text>
              <Money value={multi ? p.group_total ?? p.amount : p.amount} style={{ color: p.voided_at ? t.muted : t.success, fontSize: 32, fontWeight: '800', marginTop: 6, textDecorationLine: p.voided_at ? 'line-through' : 'none' }} />
              <View style={{ marginTop: 8 }}>{multi && !p.voided_at ? <Badge text={`${fmtDate(p.group_start)} – ${fmtDate(p.group_end)}`} tone="success" /> : remaining === 0 && !p.voided_at ? <Badge text="CYCLE FULLY PAID" tone="success" /> : null}</View>
            </Card>
            <Card style={{ marginTop: 12 }}>
              {rows.map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 0.5, borderColor: t.border }}>
                  <Text style={{ color: t.muted, fontSize: 11.5, width: 150 }}>{k}</Text>
                  {typeof v === 'string' ? <Text style={{ color: t.text, fontSize: 12, flex: 1 }}>{v}</Text> : <View style={{ flex: 1 }}>{v}</View>}
                </View>
              ))}
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: 10, gap: 8 }}>
                <Text style={{ color: t.muted, fontSize: 11.5, width: 150 }}>Confirmation SMS</Text>
                {p.sms_status ? <Badge text={p.sms_status} tone={p.sms_status === 'FAILED' ? 'error' : p.sms_status === 'SENT' || p.sms_status === 'DELIVERED' ? 'success' : 'neutral'} /> : <Text style={{ color: t.text, fontSize: 12 }}>Not sent (disabled)</Text>}
              </View>
              {p.sms_status === 'FAILED' && p.sms_id ? (
                <Button small variant="secondary" title="Retry SMS" style={{ marginTop: 10 }} onPress={async () => {
                  try { await SMSService.retry(p.sms_id!); dataBus.emit(); reload(); ToastAndroid.show('Retrying SMS…', ToastAndroid.SHORT); } catch (e: any) { Alert.alert('Retry failed', e?.message); }
                }} />
              ) : null}
            </Card>
            <Button title="🧾  PDF receipt" onPress={() => navigation.navigate('Receipt', { paymentId: id })} full />
            {!p.voided_at && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                {multi ? null : <Button title="Correct" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate('PaymentForm', { studentId: p.student_id, paymentId: id })} />}
                <Button title="Void" variant="danger" style={{ flex: 1 }} onPress={() => setVoidOpen(true)} />
              </View>
            )}
          </>
        )}
        <Sheet visible={voidOpen} onClose={() => setVoidOpen(false)} title="Void payment">
          <Text style={{ color: t.muted, fontSize: 12, marginBottom: 8 }}>The record is kept for audit but no longer counts towards the balance.{multi ? ` This voids the whole payment (all ${p!.group_months} months).` : ''}</Text>
          <TextInput value={reason} onChangeText={setReason} placeholder="Reason (e.g. entered twice)" placeholderTextColor={t.muted}
            style={{ borderWidth: 1, borderColor: t.border, borderRadius: 10, color: t.text, padding: 12 }} />
          <Button title="Void payment" variant="danger" full onPress={doVoid} />
        </Sheet>
      </FinancialGate>
    </Screen>
  );
}
