import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useData } from '../../hooks/useData';
import { useTheme } from '../../state/AppContext';
import { db } from '../../database/db';
import { BrandHeader, Card, Empty, IconButton, ListRow, PageTitle, Screen, SectionHeading, Badge } from '../../components/ui';
import { cycleStart, daysInMonth, fmtDate, MONTH_NAMES, monthRange, shiftMonth, toISO, todayISO } from '../../utils/date';

type Kind = 'billing' | 'reminder' | 'overdue' | 'paid';
interface Ev { kind: Kind; date: string; studentId: number; name: string; paymentId?: number; time?: string }

/** Non-financial calendar: names and dates only. Amounts live behind the financial lock in detail screens. */
async function loadMonth(year: number, month: number): Promise<Ev[]> {
  const { from, to } = monthRange(year, month);
  const today = todayISO();
  const ev: Ev[] = [];
  const students = await db().query<{ id: number; name: string; joining_date: string; billing_resume_from: string; status: string }>(
    'SELECT id, name, joining_date, billing_resume_from, status FROM students WHERE archived_at IS NULL',
  );
  const existing = await db().query<{ student_id: number; start_date: string }>('SELECT student_id, start_date FROM billing_cycles WHERE start_date BETWEEN ? AND ?', [from, to]);
  const seen = new Set(existing.map(e => `${e.student_id}:${e.start_date}`));
  for (const e of existing) ev.push({ kind: 'billing', date: e.start_date, studentId: e.student_id, name: students.find(s => s.id === e.student_id)?.name ?? '' });
  // Projected future anniversaries for active students.
  for (const s of students) {
    if (s.status !== 'ACTIVE') continue;
    const jy = Number(s.joining_date.slice(0, 4));
    const jm = Number(s.joining_date.slice(5, 7));
    const i = (year - jy) * 12 + (month - jm);
    if (i < 0) continue;
    const d = cycleStart(s.joining_date, i);
    if (d >= today && d >= s.billing_resume_from && !seen.has(`${s.id}:${d}`)) ev.push({ kind: 'billing', date: d, studentId: s.id, name: s.name });
  }
  const startMs = new Date(year, month - 1, 1).getTime();
  const endMs = new Date(year, month, 1).getTime();
  const rem = await db().query<{ student_id: number; name: string; scheduled_at: number }>(
    `SELECT e.student_id, s.name, e.scheduled_at FROM sms_events e JOIN students s ON s.id=e.student_id
     WHERE e.type='REMINDER' AND e.status IN ('PENDING','SENDING','SENT','DELIVERED') AND e.scheduled_at >= ? AND e.scheduled_at < ?`,
    [startMs, endMs],
  );
  for (const r of rem) {
    const dt = new Date(r.scheduled_at);
    ev.push({ kind: 'reminder', date: toISO(dt), studentId: r.student_id, name: r.name, time: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}` });
  }
  const overdue = await db().query<{ student_id: number; name: string; due_date: string }>(
    `SELECT c.student_id, s.name, c.due_date FROM billing_cycles c JOIN students s ON s.id=c.student_id
     WHERE s.archived_at IS NULL AND c.status<>'PAID' AND c.due_date BETWEEN ? AND ? AND c.due_date < ?`,
    [from, to, today],
  );
  for (const o of overdue) ev.push({ kind: 'overdue', date: o.due_date, studentId: o.student_id, name: o.name });
  const paid = await db().query<{ id: number; student_id: number; name: string; payment_date: string }>(
    `SELECT MIN(p.id) AS id, p.student_id, s.name, p.payment_date FROM payments p JOIN students s ON s.id=p.student_id
     WHERE p.voided_at IS NULL AND p.payment_date BETWEEN ? AND ? GROUP BY COALESCE(p.group_uid, p.uid)`,
    [from, to],
  );
  for (const p of paid) ev.push({ kind: 'paid', date: p.payment_date, studentId: p.student_id, name: p.name, paymentId: p.id });
  return ev;
}

export default function CalendarScreen() {
  const t = useTheme();
  const nav = useNavigation<any>();
  const today = todayISO();
  const [ym, setYm] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [selected, setSelected] = useState(today);
  const { data } = useData(() => loadMonth(ym.year, ym.month), [ym.year, ym.month]);
  const color: Record<Kind, string> = { billing: t.primary, reminder: t.info, overdue: t.error, paid: t.success };
  const label: Record<Kind, string> = { billing: 'Billing date', reminder: 'SMS reminder', overdue: 'Overdue payment', paid: 'Payment received' };

  const byDate = useMemo(() => {
    const m = new Map<string, Ev[]>();
    for (const e of data ?? []) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [data]);

  const first = new Date(ym.year, ym.month - 1, 1).getDay(); // 0=Sun
  const offset = (first + 6) % 7; // Monday-first grid
  const days = daysInMonth(ym.year, ym.month);
  const cells: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const go = (d: number) => {
    const n = shiftMonth(ym.year, ym.month, d);
    setYm(n);
    setSelected(`${n.year}-${String(n.month).padStart(2, '0')}-01`);
  };
  const dayEvents = byDate.get(selected) ?? [];

  return (
    <Screen>
      <BrandHeader right={<IconButton icon="◎" label="Today" onPress={() => { setYm({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }); setSelected(today); }} />} />
      <PageTitle eyebrow="PLAN AHEAD" title="Calendar 🗓️" subtitle="Billing dates, reminders and payments." />
      <Card style={{ marginTop: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <IconButton icon="‹" label="Previous month" onPress={() => go(-1)} />
          <Text style={{ color: t.text, fontWeight: '800', fontSize: 15 }}>{MONTH_NAMES[ym.month - 1]} {ym.year}</Text>
          <IconButton icon="›" label="Next month" onPress={() => go(1)} />
        </View>
        <View style={{ flexDirection: 'row' }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', color: t.muted, fontSize: 10, marginBottom: 6 }}>{d}</Text>)}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, w) => (
          <View key={w} style={{ flexDirection: 'row' }}>
            {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
              if (!c) return <View key={i} style={{ flex: 1, height: 46 }} />;
              const evs = byDate.get(c) ?? [];
              const kinds = [...new Set(evs.map(e => e.kind))];
              const sel = c === selected;
              return (
                <Pressable key={i} onPress={() => setSelected(c)} accessibilityLabel={`${fmtDate(c)}, ${evs.length} events`}
                  style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: sel ? t.chipBg : 'transparent', borderWidth: c === today ? 1 : 0, borderColor: t.primary }}>
                  <Text style={{ color: sel ? t.chipText : t.text, fontSize: 12.5, fontWeight: sel || c === today ? '800' : '500' }}>{Number(c.slice(8))}</Text>
                  <View style={{ flexDirection: 'row', gap: 2, marginTop: 3, height: 5 }}>
                    {kinds.map(k => <View key={k} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color[k] }} />)}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
          {(Object.keys(color) as Kind[]).map(k => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color[k] }} />
              <Text style={{ color: t.muted, fontSize: 10 }}>{label[k]}</Text>
            </View>
          ))}
        </View>
      </Card>
      <SectionHeading title={fmtDate(selected)} />
      {dayEvents.length ? (
        dayEvents.map((e, i) => (
          <ListRow key={i} title={e.name} lines={[e.time ? `${label[e.kind]} at ${e.time}` : label[e.kind]]}
            left={<View style={{ width: 10, height: 40, borderRadius: 5, backgroundColor: color[e.kind] }} />}
            right={<Badge text={e.kind.toUpperCase()} tone={e.kind === 'paid' ? 'success' : e.kind === 'overdue' ? 'error' : e.kind === 'reminder' ? 'info' : 'neutral'} />}
            onPress={() => (e.paymentId ? nav.navigate('PaymentDetails', { id: e.paymentId }) : nav.navigate('StudentDetails', { id: e.studentId }))} />
        ))
      ) : (
        <Empty text="Nothing scheduled on this day." icon="▦" />
      )}
    </Screen>
  );
}
