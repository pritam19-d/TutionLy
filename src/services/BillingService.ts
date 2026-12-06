import { db } from '../database/db';
import { NativeSms } from '../native';
import { BillingCycle, DisplayCycleStatus } from '../types';
import { cycleStart, cycleEnd, todayISO, nextBillingDate } from '../utils/date';

/**
 * Centralised billing access. Cycle GENERATION is implemented once, natively (BillingEngine.kt), so the
 * background worker and the UI share exactly the same logic; this service triggers it and reads results.
 * Policy summary (see BillingEngine.kt): anniversary cycles from the joining day, clamped to month end,
 * never chained; no cycles while paused; resume continues at the next anniversary.
 */
export const BillingService = {
  sync: () => NativeSms.syncBilling(),

  displayStatus(c: Pick<BillingCycle, 'status' | 'due_date'>, today = todayISO()): DisplayCycleStatus {
    return c.status !== 'PAID' && c.due_date < today ? 'OVERDUE' : c.status;
  },

  cycleStart,
  cycleEnd,
  nextBillingDate,

  async cyclesForStudent(studentId: number): Promise<BillingCycle[]> {
    return db().query<BillingCycle>('SELECT * FROM billing_cycles WHERE student_id=? ORDER BY cycle_index DESC', [studentId]);
  },

  async openCycles(studentId: number): Promise<BillingCycle[]> {
    return db().query<BillingCycle>("SELECT * FROM billing_cycles WHERE student_id=? AND status<>'PAID' ORDER BY cycle_index ASC", [studentId]);
  },

  async getCycle(id: number): Promise<BillingCycle | null> {
    return (await db().query<BillingCycle>('SELECT * FROM billing_cycles WHERE id=?', [id]))[0] ?? null;
  },

  async outstanding(studentId: number): Promise<number> {
    const r = await db().query<{ v: number }>('SELECT COALESCE(SUM(fee - amount_paid),0) AS v FROM billing_cycles WHERE student_id=? AND start_date<=?', [studentId, todayISO()]);
    return r[0]?.v ?? 0;
  },

  /** Per-student fee overview for the Fees screen (financial). */
  async feeOverview() {
    return db().query<{
      id: number; name: string; status: string; monthly_fee: number; outstanding: number; paid_total: number;
      open_cycles: number; overdue_cycles: number; current_cycle_id: number | null; current_status: string | null;
    }>(
      `SELECT s.id, s.name, s.status, s.monthly_fee,
         COALESCE((SELECT SUM(fee-amount_paid) FROM billing_cycles WHERE student_id=s.id AND start_date<=?),0) AS outstanding,
         COALESCE((SELECT SUM(amount) FROM payments WHERE student_id=s.id AND voided_at IS NULL),0) AS paid_total,
         (SELECT COUNT(*) FROM billing_cycles WHERE student_id=s.id AND status<>'PAID' AND start_date<=?) AS open_cycles,
         (SELECT COUNT(*) FROM billing_cycles WHERE student_id=s.id AND status<>'PAID' AND due_date < ?) AS overdue_cycles,
         (SELECT id FROM billing_cycles WHERE student_id=s.id AND start_date<=? ORDER BY cycle_index DESC LIMIT 1) AS current_cycle_id,
         (SELECT status FROM billing_cycles WHERE student_id=s.id AND start_date<=? ORDER BY cycle_index DESC LIMIT 1) AS current_status
       FROM students s WHERE s.archived_at IS NULL ORDER BY outstanding DESC, s.name`,
      Array(5).fill(todayISO()),
    );
  },
};
