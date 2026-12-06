import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../state/AppContext';
import { BillingService } from '../../services/BillingService';
import { AdvancePlan, PaymentService, PaymentError } from '../../services/PaymentService';
import { dataBus } from '../../services/lifecycle';
import { useFinancialScope, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { studentRepo } from '../../database/repositories/studentRepo';
import { NativeSystem } from '../../native';
import { BillingCycle, PaymentMethod } from '../../types';
import { fmtDate, todayISO } from '../../utils/date';
import { money } from '../../utils/format';
import { parseAmount } from '../../utils/validation';
import { Button, Card, Field, InfoNote, Screen, Segmented, SelectField, TopBar } from '../../components/ui';
import { FinancialGate } from '../../components/financial';

/**
 * New payment: enter only the amount. It clears dues oldest month first; anything extra pays the coming months
 * (the last month may be partly paid). Existing payment: correct amount/date/method of a single-month payment.
 */
export default function PaymentFormScreen({ route, navigation }: ScreenProps<'PaymentForm'>) {
  const t = useTheme();
  useFinancialScope();
  const unlocked = useFinancialUnlocked();
  const { studentId, paymentId, fullAmount } = route.params;
  const [name, setName] = useState('');
  const [due, setDue] = useState<{ total: number; months: number; overdue: number; oldest: BillingCycle | null }>({ total: 0, months: 0, overdue: 0, oldest: null });
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [editBase, setEditBase] = useState<{ cycle: BillingCycle; oldAmount: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [months, setMonths] = useState('');
  const [plan, setPlan] = useState<AdvancePlan | null>(null);
  const [planError, setPlanError] = useState<string | undefined>();
  /** Which field the teacher typed in last; the other one is filled in automatically. */
  const lastEdit = useRef<'amount' | 'months'>('amount');

  useEffect(() => {
    (async () => {
      if (!unlocked) return;
      setName((await studentRepo.get(studentId))?.name ?? '');
      if (paymentId) {
        const p = await PaymentService.get(paymentId);
        if (!p) return navigation.goBack();
        const c = await BillingService.getCycle(p.cycle_id);
        setEditBase(c ? { cycle: c, oldAmount: p.amount } : null);
        setAmount(String(p.amount));
        setDate(p.payment_date);
        setMethod(p.method);
        setNotes(p.notes);
      } else {
        await BillingService.sync().catch(() => {});
        const today = todayISO();
        const open = (await BillingService.openCycles(studentId)).filter(c => c.start_date <= today);
        const total = open.reduce((a, c) => a + c.fee - c.amount_paid, 0);
        setDue({ total, months: open.length, overdue: open.filter(c => c.due_date < today).length, oldest: open[0] ?? null });
        if (fullAmount && total > 0) setAmount(String(total));
      }
      setLoaded(true);
    })();
  }, [unlocked, studentId, paymentId, fullAmount, navigation]);

  // amount -> months (whole months covered) and the breakdown preview.
  useEffect(() => {
    if (!unlocked || paymentId) return;
    const amt = parseAmount(amount);
    if (amt === null || amt <= 0) {
      setPlan(null);
      setPlanError(undefined);
      if (lastEdit.current === 'amount') setMonths('');
      return;
    }
    let live = true;
    PaymentService.planAdvance(studentId, undefined, amt)
      .then(pl => {
        if (!live) return;
        setPlan(pl);
        setPlanError(undefined);
        if (lastEdit.current === 'amount') setMonths(String(pl.fullMonths));
      })
      .catch(e => {
        if (!live) return;
        setPlan(null);
        setPlanError(e?.message);
      });
    return () => {
      live = false;
    };
  }, [amount, studentId, unlocked, paymentId]);

  const onAmount = (v: string) => {
    lastEdit.current = 'amount';
    setAmount(v);
  };
  const onMonths = async (v: string) => {
    lastEdit.current = 'months';
    setMonths(v);
    const n = Number(v);
    if (!v || !Number.isInteger(n) || n <= 0) return;
    try {
      setAmount(String(await PaymentService.amountForMonths(studentId, undefined, n)));
    } catch (e: any) {
      setPlanError(e?.message);
    }
  };

  const maxEdit = editBase ? editBase.cycle.fee - editBase.cycle.amount_paid + editBase.oldAmount : 0;

  const save = async () => {
    const amt = parseAmount(amount);
    if (amt === null || amt <= 0) return setError('Enter an amount in whole rupees.');
    setError(undefined);
    setSaving(true);
    try {
      if (paymentId) {
        if (amt > maxEdit) throw new PaymentError(`Maximum for this month is ${money(maxEdit)}.`);
        await PaymentService.edit(paymentId, { amount: amt, date, method, notes });
        dataBus.emit();
        ToastAndroid.show('Payment corrected (no SMS sent)', ToastAndroid.SHORT);
        navigation.goBack();
      } else {
        const r = await PaymentService.recordAdvance({ studentId, amount: amt, date, method, notes });
        dataBus.emit();
        const p = r.plan;
        const last = p.parts[p.parts.length - 1];
        ToastAndroid.show(
          p.remainder === 0 ? `Payment recorded · paid up to ${fmtDate(p.end)}` : `Payment recorded · ${money(p.remainder)} left for ${fmtDate(last.start)} – ${fmtDate(last.end)}`,
          ToastAndroid.LONG,
        );
        navigation.replace('PaymentDetails', { id: r.paymentId });
      }
    } catch (e: any) {
      if (e instanceof PaymentError) setError(e.message);
      else Alert.alert('Could not save payment', e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <TopBar title={paymentId ? 'Correct payment' : 'Record payment'} onBack={navigation.goBack} />
      <FinancialGate autoPrompt onCancel={navigation.goBack}>
        <Text style={{ color: t.muted, fontSize: 12, marginBottom: 6 }}>{name}</Text>
        {!loaded ? null : (
          <>
            {paymentId && editBase ? (
              <>
                <SelectField label="Billing period" value={`${fmtDate(editBase.cycle.start_date)} – ${fmtDate(editBase.cycle.end_date)}`}
                  onPress={() => {}} hint="The month of an existing payment cannot be changed. Void it and record a new one instead." />
                <Card style={{ marginTop: 12, flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Small label="Fee" value={money(editBase.cycle.fee)} />
                  <Small label="Paid (others)" value={money(editBase.cycle.amount_paid - editBase.oldAmount)} />
                  <Small label="Max" value={money(maxEdit)} color={t.error} />
                </Card>
              </>
            ) : (
              <Card style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Small label="Due now" value={money(due.total)} color={due.total ? t.error : t.success} />
                <Small label="Unpaid months" value={String(due.months)} />
                <Small label="Overdue" value={String(due.overdue)} color={due.overdue ? t.error : undefined} />
              </Card>
            )}
            <Field label="Amount received (₹) *" value={amount} onChangeText={onAmount} keyboardType="number-pad" placeholder="e.g. 500" error={error} />
            {!paymentId ? (
              <>
                {due.total > 0 ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <Button small variant="secondary" title={`All dues (${money(due.total)})`} onPress={() => onAmount(String(due.total))} />
                    {due.oldest ? <Button small variant="secondary" title="Oldest month" onPress={() => onAmount(String(due.oldest!.fee - due.oldest!.amount_paid))} /> : null}
                  </View>
                ) : null}
                <Field label="Number of months" value={months} onChangeText={onMonths} keyboardType="number-pad" placeholder="e.g. 3"
                  hint="Filled in from the amount (oldest due month first). Or enter months to calculate the amount." />
                {planError ? <InfoNote tone="warning" text={planError} /> : null}
                {plan ? <Breakdown plan={plan} /> : due.total === 0 ? <InfoNote text="Nothing is due right now. The amount will pay the coming months in advance." /> : null}
              </>
            ) : null}
            <SelectField label="Payment date" value={fmtDate(date)} onPress={async () => { const d = await NativeSystem.pickDate(date); if (d) setDate(d); }} />
            <Segmented<PaymentMethod> label="Payment method" value={method} onChange={setMethod}
              options={[{ value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'BANK', label: 'Bank' }, { value: 'OTHER', label: 'Other' }]} />
            <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional (e.g. UPI ref no.)" multiline />
            {!paymentId
              ? <InfoNote text="One confirmation SMS covering the whole period is queued (if confirmations are enabled). The payment is saved even if the SMS fails." />
              : <InfoNote text="Corrections do not send another confirmation SMS." />}
            <Button title={paymentId ? 'Save correction' : 'Record payment'} onPress={save} loading={saving} full />
          </>
        )}
      </FinancialGate>
    </Screen>
  );
}

function Breakdown({ plan }: { plan: AdvancePlan }) {
  const t = useTheme();
  const today = todayISO();
  const last = plan.parts[plan.parts.length - 1];
  return (
    <Card style={{ marginTop: 12 }}>
      <Text style={{ color: t.muted, fontSize: 10.5 }}>THIS PAYMENT COVERS</Text>
      <Text style={{ color: t.text, fontSize: 14, fontWeight: '800', marginTop: 4 }}>{fmtDate(plan.start)} – {fmtDate(plan.end)}</Text>
      {plan.parts.map(p => (
        <View key={p.index} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, borderBottomWidth: 0.5, borderColor: t.border }}>
          <Text style={{ color: t.text, fontSize: 11.5, flex: 1 }}>
            {fmtDate(p.start)} – {fmtDate(p.end)}
            <Text style={{ color: t.muted }}>{p.due < today ? '  · overdue' : p.start > today ? '  · advance' : '  · due now'}</Text>
          </Text>
          <Text style={{ color: p.pay === p.outstanding ? t.success : t.warning ?? t.text, fontSize: 11.5, fontWeight: '700' }}>
            {money(p.pay)}{p.pay === p.outstanding ? ' ✓' : ` of ${money(p.outstanding)}`}
          </Text>
        </View>
      ))}
      <Text style={{ color: t.muted, fontSize: 11.5, marginTop: 8, lineHeight: 17 }}>
        {plan.paidUpTo ? `Fees paid up to ${fmtDate(plan.paidUpTo)}.` : 'No month is fully paid yet.'}
        {plan.remainder > 0 ? ` ${money(plan.remainder)} will still be due for ${fmtDate(last.start)} – ${fmtDate(last.end)}.` : ''}
      </Text>
    </Card>
  );
}

function Small({ label, value, color }: { label: string; value: string; color?: string }) {
  const t = useTheme();
  return (
    <View>
      <Text style={{ color: t.muted, fontSize: 10 }}>{label}</Text>
      <Text style={{ color: color ?? t.text, fontSize: 14, fontWeight: '800', marginTop: 3 }}>{value}</Text>
    </View>
  );
}
