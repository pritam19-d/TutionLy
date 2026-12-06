import React, { useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useApp } from '../../state/AppContext';
import { ReportService } from '../../services/ReportService';
import { useFinancialData, useFinancialScope } from '../../services/FinancialPrivacyService';
import { NativePdf, NativeSystem } from '../../native';
import { Button, Card, Chips, Empty, IconButton, ListRow, Screen, SectionHeading, SelectField, Sheet, TopBar } from '../../components/ui';
import { FinancialGate, Money } from '../../components/financial';
import { BarChart, LineChart } from '../../components/charts';
import { PdfPreview } from '../../components/PdfPreview';
import { fmtDate, MONTH_NAMES, monthRange, shiftMonth, todayISO } from '../../utils/date';

type Mode = 'MONTH' | 'RANGE';

export default function ReportsScreen({ navigation }: ScreenProps<'Reports'>) {
  const { settings, theme: t } = useApp();
  useFinancialScope();
  const today = todayISO();
  const [mode, setMode] = useState<Mode>('MONTH');
  const [ym, setYm] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [range, setRange] = useState({ from: monthRange(ym.year, ym.month).from, to: today });
  const [pdf, setPdf] = useState<{ path: string; fileName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const period = mode === 'MONTH' ? monthRange(ym.year, ym.month) : range;

  const { data } = useFinancialData(async () => {
    const [report, series] = await Promise.all([ReportService.range(period.from, period.to), ReportService.monthlySeries(12, ym.year, ym.month)]);
    return { report, series };
  }, [period.from, period.to, ym.year, ym.month]);
  const r = data?.report;
  const brand = [settings.center_name, settings.teacher_name].filter(Boolean).join(' · ');

  const exportCsv = async (share: boolean) => {
    if (!r) return;
    const name = `TutionLy_Report_${r.from}_${r.to}.csv`;
    try {
      const csv = ReportService.toCSV(r);
      if (share) await NativeSystem.shareFile(await NativeSystem.writeCacheFile(name, csv), 'text/csv', 'Share report');
      else if (await NativeSystem.saveDocument(name, 'text/csv', csv, null)) ToastAndroid.show('CSV saved', ToastAndroid.SHORT);
    } catch (e: any) {
      Alert.alert('Export failed', e?.message);
    }
  };
  const makePdf = async () => {
    if (!r) return;
    setBusy(true);
    try {
      const spec = ReportService.toPdfSpec(r, brand);
      setPdf({ path: await NativePdf.create(spec), fileName: `${spec.fileName}.pdf` });
    } catch (e: any) {
      Alert.alert('PDF failed', e?.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <TopBar title="Reports & analytics" onBack={navigation.goBack} />
      <FinancialGate autoPrompt onCancel={navigation.goBack}>
        <Chips value={mode} onChange={setMode} options={[{ value: 'MONTH', label: 'Monthly' }, { value: 'RANGE', label: 'Custom range' }]} />
        {mode === 'MONTH' ? (
          <Card style={{ marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <IconButton icon="‹" label="Previous month" onPress={() => setYm(shiftMonth(ym.year, ym.month, -1))} />
            <Text style={{ color: t.text, fontWeight: '800' }}>{MONTH_NAMES[ym.month - 1]} {ym.year}</Text>
            <IconButton icon="›" label="Next month" onPress={() => setYm(shiftMonth(ym.year, ym.month, 1))} />
          </Card>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <SelectField label="From" value={fmtDate(range.from)} onPress={async () => { const d = await NativeSystem.pickDate(range.from); if (d) setRange(x => ({ from: d, to: d > x.to ? d : x.to })); }} />
            </View>
            <View style={{ flex: 1 }}>
              <SelectField label="To" value={fmtDate(range.to)} onPress={async () => { const d = await NativeSystem.pickDate(range.to); if (d) setRange(x => ({ from: d < x.from ? d : x.from, to: d })); }} />
            </View>
          </View>
        )}
        {r && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
              <Stat label="Expected fees" value={r.expected} />
              <Stat label="Collected" value={r.collected} color={t.success} />
              <Stat label="Pending" value={r.pending} color={t.error} />
              <Card style={{ width: '48%', flexGrow: 1 }}>
                <Text style={{ color: t.muted, fontSize: 10.5 }}>Active students</Text>
                <Text style={{ color: t.text, fontSize: 18, fontWeight: '800', marginTop: 5 }}>{r.activeStudents}</Text>
              </Card>
            </View>
            <Card style={{ marginTop: 10, flexDirection: 'row', justifyContent: 'space-around' }}>
              {[['Fully paid', r.fullyPaid, t.success], ['Partially paid', r.partiallyPaid, t.warning], ['Unpaid', r.unpaid, t.error]].map(([l, v, c]: any) => (
                <View key={l} style={{ alignItems: 'center' }}>
                  <Text style={{ color: c, fontSize: 18, fontWeight: '800' }}>{v}</Text>
                  <Text style={{ color: t.muted, fontSize: 10 }}>{l}</Text>
                </View>
              ))}
            </Card>
            <Text style={{ color: t.muted, fontSize: 10, marginTop: 6 }}>Expected/pending count billing cycles starting in the period; collected counts payments dated in the period.</Text>

            <SectionHeading title="Export" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button small style={{ flex: 1 }} title="CSV (Excel) · Save" onPress={() => exportCsv(false)} />
              <Button small style={{ flex: 1 }} variant="secondary" title="CSV · Share" onPress={() => exportCsv(true)} />
              <Button small style={{ flex: 1 }} variant="secondary" title="PDF report" loading={busy} onPress={makePdf} />
            </View>

            {data && (
              <>
                <SectionHeading title="12-month trend" />
                <Card>
                  <BarChart labels={data.series.map(s => s.label)} series={[
                    { label: 'Expected', values: data.series.map(s => s.expected), color: t.primary },
                    { label: 'Collected', values: data.series.map(s => s.collected), color: t.success },
                    { label: 'Pending', values: data.series.map(s => s.pending), color: t.error },
                  ]} />
                </Card>
                <Card style={{ marginTop: 10 }}>
                  <LineChart labels={data.series.map(s => s.label)} series={[
                    { label: 'Collected', values: data.series.map(s => s.collected), color: t.success },
                    { label: 'Expected', values: data.series.map(s => s.expected), color: t.primary },
                  ]} />
                </Card>
              </>
            )}

            <SectionHeading title={`Students (${r.students.length})`} />
            {r.students.length ? r.students.map(s => (
              <ListRow key={s.id} title={s.name} onPress={() => navigation.navigate('StudentDetails', { id: s.id })}
                lines={[<Text style={{ color: t.muted, fontSize: 10.5 }}>Expected <Money value={s.expected} style={{ color: t.muted, fontSize: 10.5 }} /> · paid <Money value={s.paid} style={{ color: t.muted, fontSize: 10.5 }} /></Text>]}
                right={<Money value={s.pending} style={{ color: s.pending ? t.error : t.success, fontWeight: '800' }} />} />
            )) : <Empty text="No billing cycles in this period." />}
          </>
        )}
        <Sheet visible={!!pdf} onClose={() => setPdf(null)} title="PDF report">
          {pdf && <PdfPreview path={pdf.path} fileName={pdf.fileName} />}
        </Sheet>
      </FinancialGate>
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color?: string }) {
  const { theme: t } = useApp();
  return (
    <Card style={{ width: '48%', flexGrow: 1 }}>
      <Text style={{ color: t.muted, fontSize: 10.5 }}>{label}</Text>
      <Money value={value} style={{ color: color ?? t.text, fontSize: 18, fontWeight: '800', marginTop: 5 }} />
    </Card>
  );
}
