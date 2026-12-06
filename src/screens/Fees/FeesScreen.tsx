import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../../state/AppContext';
import { BillingService } from '../../services/BillingService';
import { PaymentService } from '../../services/PaymentService';
import { ReportService } from '../../services/ReportService';
import { useFinancialData, useFinancialScope } from '../../services/FinancialPrivacyService';
import { Avatar, Badge, BrandHeader, Card, Chips, Empty, IconButton, ListRow, PageTitle, Screen, SectionHeading, SmallAction } from '../../components/ui';
import { FinancialGate, Money } from '../../components/financial';
import { fmtDate } from '../../utils/date';
import { METHOD_LABEL } from '../../utils/format';

type F = 'ALL' | 'DUE' | 'OVERDUE' | 'PAID';

export default function FeesScreen() {
  const t = useTheme();
  const nav = useNavigation<any>();
  useFinancialScope();
  const [filter, setFilter] = useState<F>('ALL');
  const { data } = useFinancialData(async () => {
    await BillingService.sync().catch(() => {});
    const [overview, dash, recent] = await Promise.all([BillingService.feeOverview(), ReportService.dashboardFinancial(), PaymentService.recent(10)]);
    return { overview, dash, recent };
  });
  const list = (data?.overview ?? []).filter(s =>
    filter === 'ALL' ? true : filter === 'PAID' ? s.outstanding === 0 : filter === 'OVERDUE' ? s.overdue_cycles > 0 : s.outstanding > 0,
  );

  return (
    <Screen>
      <BrandHeader right={<IconButton icon="📊" label="Reports" onPress={() => nav.navigate('Reports')} />} />
      <PageTitle eyebrow="MONEY TRACKER" title="Fee management 💸" subtitle="Every payment, accounted for." />
      <View style={{ height: 14 }} />
      <FinancialGate autoPrompt message="Fees are protected. Authenticate to view financial details.">
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Card style={{ flex: 1 }}>
            <Text style={{ color: t.muted, fontSize: 11 }}>Expected / month</Text>
            <Money value={data?.dash.expected} style={{ color: t.text, fontSize: 20, fontWeight: '800', marginTop: 8 }} />
          </Card>
          <Card style={{ flex: 1 }}>
            <Text style={{ color: t.muted, fontSize: 11 }}>Received this month</Text>
            <Money value={data?.dash.collected} style={{ color: t.success, fontSize: 20, fontWeight: '800', marginTop: 8 }} />
          </Card>
        </View>
        <Card style={{ marginTop: 12 }}>
          <Text style={{ color: t.muted, fontSize: 11 }}>Outstanding balance (all cycles)</Text>
          <Money value={data?.dash.pending} style={{ color: t.text, fontSize: 25, fontWeight: '800', letterSpacing: -1, marginTop: 6 }} />
        </Card>

        <SectionHeading title="Student payments" />
        <Chips value={filter} onChange={setFilter} options={[
          { value: 'ALL', label: 'All' }, { value: 'DUE', label: 'Has dues' }, { value: 'OVERDUE', label: 'Overdue' }, { value: 'PAID', label: 'Fully paid' },
        ]} />
        <View style={{ height: 10 }} />
        {list.length ? (
          list.map(s => (
            <ListRow key={s.id} title={s.name} left={<Avatar name={s.name} />} onPress={() => nav.navigate('StudentDetails', { id: s.id })}
              lines={[
                <Text style={{ color: t.muted, fontSize: 10.5 }}>
                  <Money value={s.monthly_fee} style={{ color: t.muted, fontSize: 10.5 }} /> / month · outstanding{' '}
                  <Money value={s.outstanding} style={{ color: s.outstanding ? t.error : t.success, fontSize: 10.5, fontWeight: '700' }} />
                </Text>,
                s.status === 'PAUSED' ? 'Paused' : s.open_cycles ? `${s.open_cycles} open cycle${s.open_cycles > 1 ? 's' : ''}` : 'All cycles paid',
              ]}
              right={
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  {s.overdue_cycles > 0 ? <Badge text="OVERDUE" tone="error" /> : s.outstanding > 0 ? <Badge text={s.current_status === 'PARTIAL' ? 'PARTIAL' : 'DUE'} tone="warning" /> : <Badge text="PAID" tone="success" />}
                  {s.outstanding > 0 ? <SmallAction title="+ Pay" onPress={() => nav.navigate('PaymentForm', { studentId: s.id })} /> : null}
                </View>
              }
            />
          ))
        ) : (
          <Empty text="Nothing to show here." />
        )}

        <SectionHeading title="Recent transactions" />
        {data?.recent.length ? (
          data.recent.map(p => (
            <ListRow key={p.id} title={p.student_name} lines={[`${fmtDate(p.payment_date)} · ${METHOD_LABEL[p.method]}`]}
              onPress={() => nav.navigate('PaymentDetails', { id: p.id })}
              right={<Money value={p.amount} prefix="+" style={{ color: t.success, fontWeight: '800' }} />} />
          ))
        ) : (
          <Empty text="No transactions yet." />
        )}
      </FinancialGate>
    </Screen>
  );
}
