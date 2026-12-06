import { db } from '../database/db';
import { monthRange, shiftMonth, shortMonth, todayISO, fmtDate, nextBillingDate, addDays } from '../utils/date';
import { groupIN, METHOD_LABEL, receiptNo, studentCode } from '../utils/format';

/** Range report: cycles that START in [from, to] and payments DATED in [from, to]. */
async function rangeReport(from: string, to: string) {
  const cycles = await db().query<any>(
    `SELECT c.*, s.name, s.status AS student_status FROM billing_cycles c JOIN students s ON s.id=c.student_id
     WHERE c.start_date BETWEEN ? AND ? ORDER BY s.name, c.start_date`,
    [from, to],
  );
  const payments = await db().query<any>(
    `SELECT p.*, MIN(p.id) AS id, SUM(p.amount) AS amount, s.name AS student_name, MIN(c.start_date) AS start_date, MAX(c.end_date) AS end_date
     FROM payments p JOIN students s ON s.id=p.student_id JOIN billing_cycles c ON c.id=p.cycle_id
     WHERE p.voided_at IS NULL AND p.payment_date BETWEEN ? AND ? GROUP BY COALESCE(p.group_uid, p.uid) ORDER BY p.payment_date, MIN(p.id)`,
    [from, to],
  );
  const perStudent = new Map<number, { id: number; name: string; expected: number; paid: number; pending: number; cycles: number }>();
  for (const c of cycles) {
    const s = perStudent.get(c.student_id) ?? { id: c.student_id, name: c.name, expected: 0, paid: 0, pending: 0, cycles: 0 };
    s.expected += c.fee;
    s.paid += c.amount_paid;
    s.pending += c.fee - c.amount_paid;
    s.cycles++;
    perStudent.set(c.student_id, s);
  }
  const students = [...perStudent.values()];
  const active = (await db().query<{ n: number }>("SELECT COUNT(*) AS n FROM students WHERE archived_at IS NULL AND status='ACTIVE'"))[0]?.n ?? 0;
  return {
    from,
    to,
    expected: cycles.reduce((a: number, c: any) => a + c.fee, 0),
    collected: payments.reduce((a: number, p: any) => a + p.amount, 0),
    pending: cycles.reduce((a: number, c: any) => a + c.fee - c.amount_paid, 0),
    activeStudents: active,
    fullyPaid: students.filter(s => s.pending === 0 && s.expected > 0).length,
    partiallyPaid: students.filter(s => s.pending > 0 && s.paid > 0).length,
    unpaid: students.filter(s => s.pending > 0 && s.paid === 0).length,
    students,
    cycles,
    payments,
  };
}
export type RangeReport = Awaited<ReturnType<typeof rangeReport>>;

export interface MonthPoint {
  label: string;
  expected: number;
  collected: number;
  pending: number;
}

export const ReportService = {
  /** Non-financial dashboard data (safe without the financial lock). */
  async dashboardBasics() {
    const today = todayISO();
    const counts = (
      await db().query<{ active: number; paused: number }>(
        "SELECT SUM(status='ACTIVE') AS active, SUM(status='PAUSED') AS paused FROM students WHERE archived_at IS NULL",
      )
    )[0];
    // Status of each active student's current (latest) cycle.
    const st = await db().query<{ status: string | null; n: number }>(
      `SELECT (SELECT status FROM billing_cycles c WHERE c.student_id=s.id AND c.start_date<=? ORDER BY cycle_index DESC LIMIT 1) AS status, COUNT(*) AS n
       FROM students s WHERE s.archived_at IS NULL AND s.status='ACTIVE' GROUP BY 1`,
      [today],
    );
    const by = (k: string) => st.find(x => x.status === k)?.n ?? 0;
    const students = await db().query<{ id: number; name: string; joining_date: string; billing_resume_from: string }>(
      "SELECT id, name, joining_date, billing_resume_from FROM students WHERE archived_at IS NULL AND status='ACTIVE'",
    );
    const horizon = addDays(today, 14);
    const upcomingBilling = students
      .map(s => ({ id: s.id, name: s.name, date: nextBillingDate(s.joining_date, s.billing_resume_from, addDays(today, -1)) }))
      .filter(x => x.date <= horizon)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
    const overdueStudents = (
      await db().query<{ n: number }>(
        `SELECT COUNT(DISTINCT c.student_id) AS n FROM billing_cycles c JOIN students s ON s.id=c.student_id
         WHERE s.archived_at IS NULL AND c.status<>'PAID' AND c.due_date < ?`,
        [today],
      )
    )[0]?.n ?? 0;
    return {
      active: counts?.active ?? 0,
      paused: counts?.paused ?? 0,
      paid: by('PAID'),
      partial: by('PARTIAL'),
      unpaid: by('UNPAID'),
      overdueStudents,
      upcomingBilling,
    };
  },

  /** Financial dashboard numbers. Only call through useFinancialData. */
  async dashboardFinancial() {
    const today = todayISO();
    const { from, to } = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
    const r = (
      await db().query<{ expected: number; collected: number; pending: number }>(
        `SELECT
          (SELECT COALESCE(SUM(monthly_fee),0) FROM students WHERE archived_at IS NULL AND status='ACTIVE') AS expected,
          (SELECT COALESCE(SUM(amount),0) FROM payments WHERE voided_at IS NULL AND payment_date BETWEEN ? AND ?) AS collected,
          (SELECT COALESCE(SUM(c.fee-c.amount_paid),0) FROM billing_cycles c JOIN students s ON s.id=c.student_id WHERE s.archived_at IS NULL AND c.start_date<=?) AS pending`,
        [from, to, today],
      )
    )[0];
    const pendingStudents = await db().query<{ id: number; name: string; outstanding: number; overdue: number }>(
      `SELECT s.id, s.name, SUM(c.fee-c.amount_paid) AS outstanding, SUM(c.status<>'PAID' AND c.due_date < ?) AS overdue
       FROM billing_cycles c JOIN students s ON s.id=c.student_id
       WHERE s.archived_at IS NULL AND c.status<>'PAID' AND c.start_date<=? GROUP BY s.id ORDER BY outstanding DESC LIMIT 5`,
      [today, today],
    );
    const recent = await db().query<{ id: number; student_name: string; amount: number; payment_date: string; method: string }>(
      `SELECT MIN(p.id) AS id, s.name AS student_name, SUM(p.amount) AS amount, p.payment_date, p.method FROM payments p JOIN students s ON s.id=p.student_id
       WHERE p.voided_at IS NULL GROUP BY COALESCE(p.group_uid, p.uid) ORDER BY p.payment_date DESC, MIN(p.id) DESC LIMIT 5`,
    );
    return { ...r, pendingStudents, recent, series: await this.monthlySeries(6) };
  },

  /** Expected = fees of cycles starting in the month; collected = payments dated in the month; pending = still unpaid of that month's cycles. */
  async monthlySeries(months: number, endYear?: number, endMonth?: number): Promise<MonthPoint[]> {
    const t = todayISO();
    const ey = endYear ?? Number(t.slice(0, 4));
    const em = endMonth ?? Number(t.slice(5, 7));
    const out: MonthPoint[] = [];
    for (let i = months - 1; i >= 0; i--) {
      const { year, month } = shiftMonth(ey, em, -i);
      const { from, to } = monthRange(year, month);
      const r = (
        await db().query<{ expected: number; collected: number; pending: number }>(
          `SELECT (SELECT COALESCE(SUM(fee),0) FROM billing_cycles WHERE start_date BETWEEN ? AND ?) AS expected,
                  (SELECT COALESCE(SUM(amount),0) FROM payments WHERE voided_at IS NULL AND payment_date BETWEEN ? AND ?) AS collected,
                  (SELECT COALESCE(SUM(fee-amount_paid),0) FROM billing_cycles WHERE start_date BETWEEN ? AND ?) AS pending`,
          [from, to, from, to, from, to],
        )
      )[0];
      out.push({ label: shortMonth(month), expected: r.expected, collected: r.collected, pending: r.pending });
    }
    return out;
  },

  range: rangeReport,

  toCSV(r: RangeReport): string {
    const esc = (v: any) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines: string[] = [];
    const row = (...v: any[]) => lines.push(v.map(esc).join(','));
    row('Tution.ly report', `${r.from} to ${r.to}`);
    row('Expected (INR)', r.expected);
    row('Collected (INR)', r.collected);
    row('Pending (INR)', r.pending);
    row('Active students', r.activeStudents);
    row('Fully paid', r.fullyPaid, 'Partially paid', r.partiallyPaid, 'Unpaid', r.unpaid);
    row();
    row('Student ID', 'Student', 'Cycle start', 'Cycle end', 'Due date', 'Fee (INR)', 'Paid (INR)', 'Outstanding (INR)', 'Status');
    for (const c of r.cycles) row(studentCode(c.student_id), c.name, c.start_date, c.end_date, c.due_date, c.fee, c.amount_paid, c.fee - c.amount_paid, c.status);
    row();
    row('Receipt', 'Student', 'Payment date', 'Amount (INR)', 'Method', 'Billing period', 'Notes');
    for (const p of r.payments) row(receiptNo(p.id), p.student_name, p.payment_date, p.amount, METHOD_LABEL[p.method], `${p.start_date} to ${p.end_date}`, p.notes);
    // BOM so Excel opens UTF-8 (₹, Indian names) correctly.
    return '﻿' + lines.join('\r\n');
  },

  toPdfSpec(r: RangeReport, brand: string) {
    const m = (n: number) => `Rs. ${groupIN(n)}`;
    return {
      fileName: `TutionLy_Report_${r.from}_${r.to}`,
      title: 'Fee Report',
      subtitle: `${fmtDate(r.from)} – ${fmtDate(r.to)}`,
      brand,
      blocks: [
        { t: 'amount', label: 'Collected in period', value: m(r.collected), sub: `of ${m(r.expected)} expected` },
        { t: 'kv', rows: [['Expected fees', m(r.expected)], ['Collected', m(r.collected)], ['Pending', m(r.pending)], ['Active students', String(r.activeStudents)],
          ['Fully paid / Partial / Unpaid', `${r.fullyPaid} / ${r.partiallyPaid} / ${r.unpaid}`]] },
        { t: 'heading', text: 'Students' },
        { t: 'table', cols: ['Student', 'Cycles', 'Expected', 'Paid', 'Pending'], widths: [0.4, 0.12, 0.16, 0.16, 0.16], right: [false, true, true, true, true],
          rows: r.students.map(s => [s.name, String(s.cycles), m(s.expected), m(s.paid), m(s.pending)]) },
        { t: 'heading', text: 'Payments' },
        { t: 'table', cols: ['Receipt', 'Date', 'Student', 'Method', 'Amount'], widths: [0.18, 0.18, 0.34, 0.14, 0.16], right: [false, false, false, false, true],
          rows: r.payments.map((p: any) => [receiptNo(p.id), fmtDate(p.payment_date), p.student_name, METHOD_LABEL[p.method], m(p.amount)]) },
      ],
    };
  },
};
