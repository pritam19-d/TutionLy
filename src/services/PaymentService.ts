import { db, ExpectationError } from '../database/db';
import { settingsRepo } from '../database/repositories/settingsRepo';
import { Payment, PaymentMethod } from '../types';
import { cycleEnd, cycleStart, fmtDate, isValidISO, todayISO } from '../utils/date';
import { groupIN, METHOD_LABEL } from '../utils/format';
import { confirmationValues, renderTemplate } from './templates';

export interface PaymentInput {
  cycleId: number;
  amount: number;
  date: string;
  method: PaymentMethod;
  notes?: string;
}

export interface AdvanceInput {
  studentId: number;
  /** First cycle to pay; omitted = the OLDEST unpaid month (then the following months, then future months). */
  startCycleId?: number;
  amount: number;
  date: string;
  method: PaymentMethod;
  notes?: string;
}

/** One month an advance can pay into: an existing open cycle, or a future cycle that does not exist yet. */
export interface AdvanceSlot { index: number; start: string; end: string; due: string; fee: number; outstanding: number; existingId: number | null }
export interface AdvancePart extends AdvanceSlot { pay: number }
export interface AdvancePlan {
  parts: AdvancePart[];
  /** Months paid completely by this payment. */
  fullMonths: number;
  /** Balance left in the last month touched (0 when it is fully paid). */
  remainder: number;
  start: string;
  end: string;
  /** End of the last fully paid month, or null if none is fully paid. */
  paidUpTo: string | null;
}

/** Months beyond the latest existing cycle a payment may pay ahead. */
export const MAX_ADVANCE_MONTHS = 60;

const RECOMPUTE_WHERE = (where: string) => `UPDATE billing_cycles SET
    amount_paid = (SELECT COALESCE(SUM(amount),0) FROM payments WHERE cycle_id = billing_cycles.id AND voided_at IS NULL),
    status = CASE
      WHEN (SELECT COALESCE(SUM(amount),0) FROM payments WHERE cycle_id = billing_cycles.id AND voided_at IS NULL) >= fee THEN 'PAID'
      WHEN (SELECT COALESCE(SUM(amount),0) FROM payments WHERE cycle_id = billing_cycles.id AND voided_at IS NULL) > 0 THEN 'PARTIAL'
      ELSE 'UNPAID' END
  WHERE ${where}`;
const RECOMPUTE_CYCLE = RECOMPUTE_WHERE('id = ?');

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;

export class PaymentError extends Error {}

/** Hook for triggering native SMS dispatch after a write (replaced in tests). */
let afterWrite: () => void = () => {
  // Lazy import keeps this module usable from Jest without native modules.
  const { NativeSms } = require('../native');
  NativeSms.runEngine().catch(() => {});
};
export const setAfterPaymentHook = (fn: () => void) => {
  afterWrite = fn;
};

function validate(input: { amount: number; date: string; method: PaymentMethod }) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new PaymentError('Enter an amount greater than zero (whole rupees).');
  if (!isValidISO(input.date)) throw new PaymentError('Pick a valid payment date.');
  if (!['CASH', 'UPI', 'BANK', 'OTHER'].includes(input.method)) throw new PaymentError('Choose a payment method.');
}

/**
 * The months a payment fills, in order: oldest unpaid month first (or the chosen cycle), then every later open cycle,
 * then new future cycles at the student's current monthly fee. Same anniversary dates as BillingEngine.kt.
 */
async function advanceSlots(studentId: number, startCycleId: number | undefined, limit: number): Promise<AdvanceSlot[]> {
  const st = (
    await db().query<{ joining_date: string; billing_resume_from: string; monthly_fee: number; status: string; archived_at: number | null }>(
      'SELECT joining_date, billing_resume_from, monthly_fee, status, archived_at FROM students WHERE id=?',
      [studentId],
    )
  )[0];
  if (!st || st.archived_at) throw new PaymentError('Student not found.');
  if (st.status !== 'ACTIVE') throw new PaymentError('Resume this student before recording an advance payment.');
  const cycles = await db().query<{ id: number; cycle_index: number; start_date: string; end_date: string; due_date: string; fee: number; amount_paid: number }>(
    'SELECT id, cycle_index, start_date, end_date, due_date, fee, amount_paid FROM billing_cycles WHERE student_id=? ORDER BY cycle_index',
    [studentId],
  );
  const byIndex = new Map(cycles.map(c => [c.cycle_index, c]));
  const maxIndex = cycles.length ? cycles[cycles.length - 1].cycle_index : -1;
  let i: number;
  if (startCycleId != null) {
    const c = cycles.find(x => x.id === startCycleId);
    if (!c) throw new PaymentError('Billing cycle not found.');
    i = c.cycle_index;
  } else {
    // Oldest unpaid month first; paid cycles are skipped below.
    i = cycles.length ? cycles[0].cycle_index : 0;
  }
  const out: AdvanceSlot[] = [];
  const firstNew = maxIndex + 1;
  let ahead = 0;
  for (; out.length < limit && i < firstNew + 2400; i++) {
    const c = byIndex.get(i);
    if (c) {
      const o = c.fee - c.amount_paid;
      if (o > 0) out.push({ index: i, start: c.start_date, end: c.end_date, due: c.due_date, fee: c.fee, outstanding: o, existingId: c.id });
    } else if (i > maxIndex) {
      // Never fill months skipped by a pause: only months after the latest cycle, from the resume date on.
      const start = cycleStart(st.joining_date, i);
      if (start < st.billing_resume_from || st.monthly_fee <= 0) continue;
      if (++ahead > MAX_ADVANCE_MONTHS) break;
      out.push({ index: i, start, end: cycleEnd(st.joining_date, i), due: cycleStart(st.joining_date, i + 1), fee: st.monthly_fee, outstanding: st.monthly_fee, existingId: null });
    }
  }
  return out;
}

export function allocateAdvance(slots: AdvanceSlot[], amount: number): AdvancePlan {
  const parts: AdvancePart[] = [];
  let left = amount;
  for (const s of slots) {
    if (left <= 0) break;
    const pay = Math.min(left, s.outstanding);
    parts.push({ ...s, pay });
    left -= pay;
  }
  if (left > 0) throw new PaymentError(slots.length ? `A payment can cover at most ${MAX_ADVANCE_MONTHS} months ahead.` : 'Set a monthly fee for this student first.');
  const full = parts.filter(p => p.pay === p.outstanding);
  const last = parts[parts.length - 1];
  return {
    parts,
    fullMonths: full.length,
    remainder: last ? last.outstanding - last.pay : 0,
    start: parts[0]?.start ?? '',
    end: last?.end ?? '',
    paidUpTo: full.length && full.length === parts.length ? last.end : full.length ? full[full.length - 1].end : null,
  };
}

/** status_line of an advance confirmation SMS. */
export function advanceStatusLine(plan: AdvancePlan): string {
  if (plan.remainder === 0) return `Fees are paid up to ${fmtDate(plan.end)}.`;
  const last = plan.parts[plan.parts.length - 1];
  return `${plan.paidUpTo ? `Fees are paid up to ${fmtDate(plan.paidUpTo)}. ` : ''}Balance of ₹${groupIN(plan.remainder)} remains for ${fmtDate(last.start)} - ${fmtDate(last.end)}.`;
}

export const PaymentService = {
  /**
   * Records one payment as its own transaction row, updates the cycle balance and (when enabled) queues
   * exactly one confirmation SMS keyed by the payment uid — all atomically. SMS failure never affects the payment.
   */
  async record(input: PaymentInput): Promise<{ paymentId: number; remaining: number; smsQueued: boolean }> {
    validate(input);
    const cyc = (
      await db().query<{ id: number; student_id: number; fee: number; amount_paid: number; start_date: string; end_date: string }>(
        'SELECT id, student_id, fee, amount_paid, start_date, end_date FROM billing_cycles WHERE id=?',
        [input.cycleId],
      )
    )[0];
    if (!cyc) throw new PaymentError('Billing cycle not found.');
    const outstanding = cyc.fee - cyc.amount_paid;
    if (outstanding <= 0) throw new PaymentError('This billing cycle is already fully paid.');
    if (input.amount > outstanding) throw new PaymentError(`Amount exceeds the outstanding balance (₹${outstanding}). Turn on "Advance payment" to pay for more months.`);

    const today = todayISO();
    const st = (
      await db().query<{ name: string; parent_name: string; sms_confirmations: number; total: number }>(
        `SELECT name, parent_name, sms_confirmations,
           (SELECT COALESCE(SUM(fee-amount_paid),0) FROM billing_cycles WHERE student_id=students.id AND start_date<=?) AS total
         FROM students WHERE id=?`,
        [today, cyc.student_id],
      )
    )[0];
    const settings = await settingsRepo.all();
    const remaining = outstanding - input.amount;
    const sendSms = settings.confirmations_enabled === '1' && st?.sms_confirmations === 1;
    const id = uid();
    const t = Date.now();
    const stmts: any[] = [
      {
        sql: `INSERT INTO payments(uid, student_id, cycle_id, amount, payment_date, method, notes, created_at, updated_at)
              SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT fee - amount_paid FROM billing_cycles WHERE id=?) >= ?`,
        params: [id, cyc.student_id, cyc.id, input.amount, input.date, input.method, (input.notes ?? '').trim(), t, t, cyc.id, input.amount],
        expect: 'one',
        error: 'Amount exceeds the outstanding balance.',
      },
      { sql: RECOMPUTE_CYCLE, params: [cyc.id], expect: 'one', error: 'Billing cycle not found.' },
    ];
    if (sendSms) {
      const message = renderTemplate(
        settings.confirmation_template,
        confirmationValues({
          student: st.name, parent: st.parent_name, paid: input.amount, fee: cyc.fee, remaining,
          totalOutstanding: Math.max(0, st.total - (cyc.start_date <= today ? input.amount : 0)), date: input.date, method: METHOD_LABEL[input.method],
          start: cyc.start_date, end: cyc.end_date, teacher: settings.teacher_name, center: settings.center_name,
        }),
      );
      stmts.push({
        sql: `INSERT OR IGNORE INTO sms_events(event_key, type, student_id, cycle_id, payment_id, message, status, scheduled_at, created_at, updated_at)
              SELECT 'PAY:' || uid, 'PAYMENT', student_id, cycle_id, id, ?, 'PENDING', ?, ?, ? FROM payments WHERE uid=?`,
        params: [message, t, t, t, id],
      });
    }
    let res;
    try {
      res = await db().transaction(stmts);
    } catch (e) {
      if (e instanceof ExpectationError) throw new PaymentError(e.message);
      throw e;
    }
    if (sendSms) afterWrite();
    return { paymentId: res[0].insertId, remaining, smsQueued: sendSms };
  },

  /** Preview of how an advance amount is spread over months (no writes). */
  async planAdvance(studentId: number, startCycleId: number | undefined, amount: number): Promise<AdvancePlan> {
    if (!Number.isInteger(amount) || amount <= 0) throw new PaymentError('Enter an amount greater than zero (whole rupees).');
    return allocateAdvance(await advanceSlots(studentId, startCycleId, 100000), amount);
  },

  /** Amount that clears [months] months, starting at the chosen cycle. */
  async amountForMonths(studentId: number, startCycleId: number | undefined, months: number): Promise<number> {
    const slots = await advanceSlots(studentId, startCycleId, Math.max(0, Math.min(months, 100000)));
    return slots.reduce((a, s) => a + s.outstanding, 0);
  },

  /**
   * Advance payment for several months, in ONE transaction: creates the future cycles it needs (same dates as the
   * native generator; INSERT OR IGNORE keeps it idempotent), stores one payment row per month (shared group_uid,
   * each guarded against overpaying its cycle) and queues ONE confirmation SMS covering the whole period.
   */
  async recordAdvance(input: AdvanceInput): Promise<{ paymentId: number; plan: AdvancePlan; smsQueued: boolean }> {
    validate(input);
    const plan = await this.planAdvance(input.studentId, input.startCycleId, input.amount);
    const st = (
      await db().query<{ name: string; parent_name: string; sms_confirmations: number }>(
        'SELECT name, parent_name, sms_confirmations FROM students WHERE id=?',
        [input.studentId],
      )
    )[0];
    const settings = await settingsRepo.all();
    const sendSms = settings.confirmations_enabled === '1' && st?.sms_confirmations === 1;
    const group = uid();
    const t = Date.now();
    const notes = (input.notes ?? '').trim();
    const cycleRef = 'student_id=? AND cycle_index=?';
    const stmts: any[] = [];
    const uids: string[] = [];
    for (const p of plan.parts) {
      if (p.existingId == null) {
        stmts.push({
          sql: `INSERT OR IGNORE INTO billing_cycles(student_id,cycle_index,start_date,end_date,due_date,fee,amount_paid,status,created_at)
                VALUES(?,?,?,?,?,?,0,'UNPAID',?)`,
          params: [input.studentId, p.index, p.start, p.end, p.due, p.fee, t],
        });
      }
      const pu = uid();
      uids.push(pu);
      stmts.push(
        {
          sql: `INSERT INTO payments(uid, student_id, cycle_id, amount, payment_date, method, notes, group_uid, created_at, updated_at)
                SELECT ?,?,id,?,?,?,?,?,?,? FROM billing_cycles WHERE ${cycleRef} AND fee - amount_paid >= ?`,
          params: [pu, input.studentId, p.pay, input.date, input.method, notes, group, t, t, input.studentId, p.index, p.pay],
          expect: 'one',
          error: 'The balance changed while saving. Please try again.',
        },
        { sql: RECOMPUTE_WHERE(cycleRef), params: [input.studentId, p.index], expect: 'one', error: 'Billing cycle not found.' },
      );
    }
    if (sendSms) {
      const today = todayISO();
      const before = (
        await db().query<{ v: number }>('SELECT COALESCE(SUM(fee-amount_paid),0) AS v FROM billing_cycles WHERE student_id=? AND start_date<=?', [input.studentId, today])
      )[0]?.v ?? 0;
      const paidNow = plan.parts.filter(p => p.start <= today).reduce((a, p) => a + p.pay, 0);
      const last = plan.parts[plan.parts.length - 1];
      const message = renderTemplate(
        settings.confirmation_template,
        confirmationValues({
          student: st.name, parent: st.parent_name, paid: input.amount, fee: last.fee, remaining: plan.remainder,
          totalOutstanding: Math.max(0, before - paidNow), date: input.date, method: METHOD_LABEL[input.method],
          start: plan.start, end: plan.end, teacher: settings.teacher_name, center: settings.center_name, months: plan.parts.length, statusLine: advanceStatusLine(plan),
        }),
      );
      stmts.push({
        sql: `INSERT OR IGNORE INTO sms_events(event_key, type, student_id, cycle_id, payment_id, message, status, scheduled_at, created_at, updated_at)
              SELECT 'PAY:' || uid, 'PAYMENT', student_id, cycle_id, id, ?, 'PENDING', ?, ?, ? FROM payments WHERE uid=?`,
        params: [message, t, t, t, uids[0]],
      });
    }
    try {
      await db().transaction(stmts);
    } catch (e) {
      if (e instanceof ExpectationError) throw new PaymentError(e.message);
      throw e;
    }
    if (sendSms) afterWrite();
    const first = await db().query<{ id: number }>('SELECT id FROM payments WHERE uid=?', [uids[0]]);
    return { paymentId: first[0].id, plan, smsQueued: sendSms };
  },

  /** Corrections never send another confirmation SMS. */
  async edit(paymentId: number, input: Omit<PaymentInput, 'cycleId'>): Promise<void> {
    validate(input);
    const p = await this.get(paymentId);
    if (!p) throw new PaymentError('Payment not found.');
    if (p.voided_at) throw new PaymentError('A voided payment cannot be edited.');
    if (p.group_uid) {
      const n = (await db().query<{ n: number }>('SELECT COUNT(*) AS n FROM payments WHERE group_uid=?', [p.group_uid]))[0].n;
      if (n > 1) throw new PaymentError('This payment covers several months. Void it and record it again instead.');
    }
    try {
      await db().transaction([
        {
          sql: `UPDATE payments SET amount=?, payment_date=?, method=?, notes=?, updated_at=?
                WHERE id=? AND voided_at IS NULL
                  AND (SELECT fee - amount_paid FROM billing_cycles WHERE id=payments.cycle_id) + amount >= ?`,
          params: [input.amount, input.date, input.method, (input.notes ?? '').trim(), Date.now(), paymentId, input.amount],
          expect: 'one',
          error: 'New amount exceeds the cycle fee.',
        },
        { sql: RECOMPUTE_CYCLE, params: [p.cycle_id], expect: 'one' },
      ]);
    } catch (e) {
      if (e instanceof ExpectationError) throw new PaymentError(e.message);
      throw e;
    }
  },

  /** Voiding keeps the record (audit trail) but removes it from balances. An advance payment is voided as a whole. */
  async void(paymentId: number, reason: string): Promise<void> {
    const p = await this.get(paymentId);
    if (!p) throw new PaymentError('Payment not found.');
    const t = Date.now();
    const rows = p.group_uid
      ? await db().query<{ id: number; cycle_id: number }>('SELECT id, cycle_id FROM payments WHERE group_uid=? AND voided_at IS NULL', [p.group_uid])
      : [{ id: p.id, cycle_id: p.cycle_id }];
    if (!rows.length) throw new PaymentError('Payment already voided.');
    const stmts: any[] = [];
    for (const r of rows) {
      stmts.push(
        { sql: 'UPDATE payments SET voided_at=?, void_reason=?, updated_at=? WHERE id=? AND voided_at IS NULL', params: [t, reason.trim() || 'Voided', t, r.id], expect: 'one', error: 'Payment already voided.' },
        { sql: RECOMPUTE_CYCLE, params: [r.cycle_id], expect: 'one' },
        { sql: "UPDATE sms_events SET status='CANCELLED', failure_reason='Payment voided', updated_at=? WHERE payment_id=? AND status='PENDING'", params: [t, r.id] },
      );
    }
    await db().transaction(stmts);
  },

  async get(id: number): Promise<Payment | null> {
    return (await db().query<Payment>('SELECT * FROM payments WHERE id=?', [id]))[0] ?? null;
  },

  async forStudent(studentId: number) {
    return db().query<Payment & { start_date: string; end_date: string; group_size: number }>(
      `SELECT p.*, MIN(p.id) AS id, SUM(p.amount) AS amount, MIN(c.start_date) AS start_date, MAX(c.end_date) AS end_date,
         COUNT(*) AS group_size
       FROM payments p JOIN billing_cycles c ON c.id=p.cycle_id
       WHERE p.student_id=? GROUP BY COALESCE(p.group_uid, p.uid) ORDER BY p.payment_date DESC, MIN(p.id) DESC`,
      [studentId],
    );
  },

  async recent(limit = 10) {
    return db().query<Payment & { student_name: string }>(
      `SELECT p.*, MIN(p.id) AS id, SUM(p.amount) AS amount, s.name AS student_name FROM payments p JOIN students s ON s.id=p.student_id
       WHERE p.voided_at IS NULL GROUP BY COALESCE(p.group_uid, p.uid) ORDER BY p.payment_date DESC, MIN(p.id) DESC LIMIT ?`,
      [limit],
    );
  },

  /** Everything needed for a receipt / payment details view. group_* are set for advance payments (whole payment). */
  async details(id: number) {
    return (
      await db().query<Payment & {
        student_name: string; parent_name: string; fee: number; amount_paid: number; start_date: string; end_date: string; due_date: string;
        paid_before: number; sms_status: string | null; sms_id: number | null;
        group_total: number | null; group_months: number | null; group_start: string | null; group_end: string | null; group_last_balance: number | null;
      }>(
        `SELECT p.*, s.name AS student_name, s.parent_name, c.fee, c.amount_paid, c.start_date, c.end_date, c.due_date,
           (SELECT COALESCE(SUM(amount),0) FROM payments q WHERE q.cycle_id=p.cycle_id AND q.voided_at IS NULL
              AND (q.payment_date < p.payment_date OR (q.payment_date = p.payment_date AND q.id < p.id))) AS paid_before,
           (SELECT e.status FROM sms_events e JOIN payments g ON g.id=e.payment_id
              WHERE g.id=p.id OR (p.group_uid IS NOT NULL AND g.group_uid=p.group_uid) ORDER BY e.id DESC LIMIT 1) AS sms_status,
           (SELECT e.id FROM sms_events e JOIN payments g ON g.id=e.payment_id
              WHERE g.id=p.id OR (p.group_uid IS NOT NULL AND g.group_uid=p.group_uid) ORDER BY e.id DESC LIMIT 1) AS sms_id,
           (SELECT SUM(g.amount) FROM payments g WHERE g.group_uid=p.group_uid) AS group_total,
           (SELECT COUNT(*) FROM payments g WHERE g.group_uid=p.group_uid) AS group_months,
           (SELECT MIN(gc.start_date) FROM payments g JOIN billing_cycles gc ON gc.id=g.cycle_id WHERE g.group_uid=p.group_uid) AS group_start,
           (SELECT MAX(gc.end_date) FROM payments g JOIN billing_cycles gc ON gc.id=g.cycle_id WHERE g.group_uid=p.group_uid) AS group_end,
           (SELECT gc.fee - (SELECT COALESCE(SUM(q.amount),0) FROM payments q WHERE q.cycle_id=gc.id AND q.voided_at IS NULL
                AND (q.group_uid IS NULL OR q.group_uid<>p.group_uid) AND q.created_at <= p.created_at) - g.amount
              FROM payments g JOIN billing_cycles gc ON gc.id=g.cycle_id WHERE g.group_uid=p.group_uid
              ORDER BY gc.cycle_index DESC LIMIT 1) AS group_last_balance
         FROM payments p JOIN students s ON s.id=p.student_id JOIN billing_cycles c ON c.id=p.cycle_id WHERE p.id=?`,
        [id],
      )
    )[0] ?? null;
  },
};
