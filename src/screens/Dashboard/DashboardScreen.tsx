import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useData } from '../../hooks/useData';
import { useApp } from '../../state/AppContext';
import { ReportService } from '../../services/ReportService';
import { BillingService } from '../../services/BillingService';
import { SMSService } from '../../services/SMSService';
import { useFinancialData, useFinancialScope, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { Avatar, BrandHeader, Card, Empty, Gradient, IconButton, ListRow, PageTitle, Progress, Screen, SectionHeading, Badge } from '../../components/ui';
import { LockedCard, Money, unlockFinancial } from '../../components/financial';
import { BarChart, LineChart } from '../../components/charts';
import { fmtDate, fmtDateTime, todayISO } from '../../utils/date';
import { METHOD_LABEL } from '../../utils/format';
import { useLicenceStatus } from '../../services/LicenseService';

export default function DashboardScreen() {
  const nav = useNavigation<any>();
  const { settings, theme: t } = useApp();
  const licence = useLicenceStatus();
  useFinancialScope();
  const unlocked = useFinancialUnlocked();
  const basics = useData(async () => {
    await BillingService.sync().catch(() => {});
    const [b, reminders] = await Promise.all([ReportService.dashboardBasics(), SMSService.upcomingReminders(4)]);
    return { ...b, reminders };
  });
  const fin = useFinancialData(() => ReportService.dashboardFinancial());
  const b = basics.data;
  const f = fin.data;
  const progress = f && f.expected ? f.collected / f.expected : 0;
  const today = todayISO();

  return (
    <Screen refreshing={basics.refreshing} onRefresh={basics.refresh} padBottom={20}>
      <BrandHeader right={<IconButton icon="✉️" label="SMS centre" onPress={() => nav.navigate('SmsCenter')} />} />
      <PageTitle eyebrow="YOUR OVERVIEW" title={`Hey, ${settings.teacher_name || 'Teacher'}! 👋`} subtitle="Here's what's happening today." />
      {licence?.warn ? (
        <Card onPress={() => nav.navigate('About')} accessibilityLabel="Renew app">
          <Text style={{ color: t.warning ?? t.text, fontWeight: '800' }}>⏳ App expires {licence.daysLeft === 0 ? 'today' : `in ${licence.daysLeft} day${licence.daysLeft === 1 ? '' : 's'}`} ({fmtDate(licence.expiry)})</Text>
          <Text style={{ color: t.muted, fontSize: 11.5, marginTop: 4 }}>Tap to contact the developer and renew.</Text>
        </Card>
      ) : null}

      <View style={styles.hero}>
        <Gradient from={t.heroFrom} to={t.heroTo} r={19} />
        <View style={styles.tag}><Text style={styles.tagText}>✦ MONTHLY COLLECTION</Text></View>
        <Money value={f?.collected} style={styles.heroAmount} />
        <Text style={styles.heroSub}>Collected this month</Text>
        {unlocked && f ? (
          <>
            <Progress value={progress} />
            <Text style={styles.heroSub}>
              <Money value={f.expected} style={styles.heroSub} /> expected this month · {Math.round(progress * 100)}%
            </Text>
          </>
        ) : (
          <Pressable accessibilityRole="button" onPress={unlockFinancial} style={styles.heroLock}>
            <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '700' }}>🔒  Authenticate to view financial details</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.grid}>
        <Stat icon="👩‍🎓" value={String(b?.active ?? 0)} label="Active students" onPress={() => nav.navigate('Students')} />
        <Card style={styles.stat} onPress={() => nav.navigate('Fees')} accessibilityLabel="Pending fees">
          <Text style={styles.statIcon}>⏳</Text>
          <Money value={f?.pending} style={[styles.statValue, { color: t.text }]} />
          <Text style={[styles.statLabel, { color: t.muted }]}>Pending fees</Text>
        </Card>
        <Stat icon="✉️️" value={String(b?.reminders.length ?? 0)} label="Upcoming reminders" onPress={() => nav.navigate('SmsCenter')} />
        <Stat icon="💚" value={String(b?.paid ?? 0)} label="Paid students" onPress={() => nav.navigate('Fees')} />
      </View>

      <Card style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        <Mini label="Fully paid" value={b?.paid ?? 0} color={t.success} />
        <Mini label="Partially paid" value={b?.partial ?? 0} color={t.warning} />
        <Mini label="Unpaid" value={b?.unpaid ?? 0} color={t.error} />
        <Mini label="Overdue" value={b?.overdueStudents ?? 0} color={t.error} />
      </Card>
      <Text style={{ color: t.muted, fontSize: 10, marginTop: 6 }}>Status of each active student's current billing cycle.</Text>

      <SectionHeading title="Quick actions" />
      <View style={styles.quick}>
        {[
          ['➕', 'Add student', () => nav.navigate('StudentForm')],
          ['👥', 'Students', () => nav.navigate('Students')],
          ['✉️️', 'SMS', () => nav.navigate('SmsCenter')],
          ['📊', 'Reports', () => nav.navigate('Reports')],
        ].map(([icon, label, fn]: any) => (
          <Card key={label} style={styles.quickBtn} onPress={fn} accessibilityLabel={label}>
            <Text style={{ fontSize: 19, color: t.text }}>{icon}</Text>
            <Text style={{ fontSize: 10, color: t.text, marginTop: 7 }}>{label}</Text>
          </Card>
        ))}
      </View>

      <SectionHeading title="Upcoming billing dates" action="Calendar →" onAction={() => nav.navigate('Calendar')} />
      {b?.upcomingBilling.length ? (
        b.upcomingBilling.map(u => (
          <ListRow key={u.id} title={u.name} lines={[u.date === today ? 'New cycle starts today' : `New cycle starts ${fmtDate(u.date)}`]}
            left={<Avatar name={u.name} label={u.date.slice(8)} />} onPress={() => nav.navigate('StudentDetails', { id: u.id })} />
        ))
      ) : (
        <Empty text="No billing dates in the next 14 days." icon="▦" />
      )}

      <SectionHeading title="Upcoming SMS reminders" action="SMS centre →" onAction={() => nav.navigate('SmsCenter')} />
      {b?.reminders.length ? (
        b.reminders.map(r => (
          <ListRow key={r.id} title={r.student_name ?? ''} lines={[`Scheduled ${fmtDateTime(r.scheduled_at)}`]} left={<Avatar name={r.student_name ?? ''} label="✉️" />} />
        ))
      ) : (
        <Empty text={settings.reminders_enabled === '1' ? 'No reminders scheduled yet.' : 'Automatic reminders are off. Enable them in SMS settings.'} icon="✉️" />
      )}

      <SectionHeading title="Pending payments" action="View all →" onAction={() => nav.navigate('Fees')} />
      {!unlocked ? (
        <LockedCard compact />
      ) : f?.pendingStudents.length ? (
        f.pendingStudents.map(p => (
          <ListRow key={p.id} title={p.name} left={<Avatar name={p.name} />} onPress={() => nav.navigate('StudentDetails', { id: p.id })}
            lines={[<Money value={p.outstanding} prefix="Pending: " style={{ color: t.muted, fontSize: 10.5 }} />]}
            right={p.overdue > 0 ? <Badge text="OVERDUE" tone="error" /> : <Badge text="DUE" tone="warning" />} />
        ))
      ) : (
        <Empty text="All payments completed! 🎉" />
      )}

      <SectionHeading title="Recent transactions" />
      {!unlocked ? (
        <LockedCard compact />
      ) : f?.recent.length ? (
        f.recent.map(p => (
          <ListRow key={p.id} title={p.student_name} lines={[`${fmtDate(p.payment_date)} · ${METHOD_LABEL[p.method]}`]}
            onPress={() => nav.navigate('PaymentDetails', { id: p.id })}
            right={<Money value={p.amount} prefix="+" style={{ color: t.success, fontWeight: '800', fontSize: 13 }} />} />
        ))
      ) : (
        <Empty text="No transactions yet." />
      )}

      <SectionHeading title="Analytics · last 6 months" action="Reports →" onAction={() => nav.navigate('Reports')} />
      {!unlocked || !f ? (
        <LockedCard compact message="Charts are hidden until you authenticate" />
      ) : (
        <>
          <Card>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 12, marginBottom: 10 }}>Monthly income</Text>
            <BarChart labels={f.series.map(s => s.label)} series={[
              { label: 'Expected', values: f.series.map(s => s.expected), color: t.primary },
              { label: 'Collected', values: f.series.map(s => s.collected), color: t.success },
              { label: 'Pending', values: f.series.map(s => s.pending), color: t.error },
            ]} />
          </Card>
          <Card style={{ marginTop: 10 }}>
            <Text style={{ color: t.text, fontWeight: '700', fontSize: 12, marginBottom: 6 }}>Collection trend</Text>
            <LineChart labels={f.series.map(s => s.label)} series={[{ label: 'Collected', values: f.series.map(s => s.collected), color: t.success }]} />
          </Card>
        </>
      )}
    </Screen>
  );
}

function Stat({ icon, value, label, onPress }: { icon: string; value: string; label: string; onPress?: () => void }) {
  const { theme: t } = useApp();
  return (
    <Card style={styles.stat} onPress={onPress} accessibilityLabel={label}>
      <Text style={styles.statIcon}>{icon}</Text>
      <Text style={[styles.statValue, { color: t.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: t.muted }]}>{label}</Text>
    </Card>
  );
}

function Mini({ label, value, color }: { label: string; value: number; color: string }) {
  const { theme: t } = useApp();
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ color, fontSize: 18, fontWeight: '800' }}>{value}</Text>
      <Text style={{ color: t.muted, fontSize: 9.5, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: 19, padding: 20, marginVertical: 20, overflow: 'hidden' },
  tag: { backgroundColor: 'rgba(255,255,255,0.13)', alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 20 },
  tagText: { color: '#fff', fontSize: 10 },
  heroAmount: { color: '#fff', fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 12, marginBottom: 4 },
  heroSub: { color: '#E3D9FF', fontSize: 11 },
  heroLock: { marginTop: 14, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 11, paddingVertical: 10, alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 10 },
  stat: { width: '48%', flexGrow: 1 },
  statIcon: { fontSize: 20 },
  statValue: { fontSize: 21, fontWeight: '800', marginTop: 8, marginBottom: 3 },
  statLabel: { fontSize: 11 },
  quick: { flexDirection: 'row', gap: 9 },
  quickBtn: { flex: 1, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 4 },
});
