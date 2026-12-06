import { db, Stmt } from '../database/db';
import { DEFAULT_SETTINGS, DEVICE_ONLY_KEYS } from '../database/repositories/settingsRepo';
import { MIGRATIONS } from '../database/migrations';

export const BACKUP_FORMAT = 'tutionly-backup';
export const BACKUP_VERSION = 1;

const TABLES = {
  students: ['id', 'name', 'parent_name', 'student_phone', 'parent_phone', 'joining_date', 'monthly_fee', 'address', 'notes', 'status',
    'billing_resume_from', 'paused_at', 'sms_reminders', 'sms_confirmations', 'recipient_pref', 'archived_at', 'created_at', 'updated_at'],
  billing_cycles: ['id', 'student_id', 'cycle_index', 'start_date', 'end_date', 'due_date', 'fee', 'amount_paid', 'status', 'created_at'],
  payments: ['id', 'uid', 'student_id', 'cycle_id', 'amount', 'payment_date', 'method', 'notes', 'voided_at', 'void_reason', 'group_uid', 'created_at', 'updated_at'],
  sms_events: ['id', 'event_key', 'type', 'student_id', 'cycle_id', 'payment_id', 'recipient', 'message', 'sim_used', 'status', 'failure_reason',
    'attempts', 'parts_total', 'parts_sent', 'parts_failed', 'parts_delivered', 'scheduled_at', 'sent_at', 'delivered_at', 'created_at', 'updated_at'],
} as const;
type Table = keyof typeof TABLES;

export interface Backup {
  format: string;
  version: number;
  schema: number;
  exportedAt: string;
  data: { [K in Table]: any[] } & { settings: { key: string; value: string }[] };
}

export interface BackupPreview {
  valid: boolean;
  errors: string[];
  exportedAt?: string;
  counts: Record<string, number>;
}

export const BackupService = {
  /** Contains app data only. Never contains Android credentials, PINs or cryptographic secrets (none are stored). */
  async export(): Promise<string> {
    const data: any = {};
    for (const [t, cols] of Object.entries(TABLES)) data[t] = await db().query(`SELECT ${cols.join(',')} FROM ${t} ORDER BY id`);
    data.settings = (await db().query<{ key: string; value: string }>('SELECT key, value FROM settings')).filter(
      s => !DEVICE_ONLY_KEYS.includes(s.key as any),
    );
    const b: Backup = { format: BACKUP_FORMAT, version: BACKUP_VERSION, schema: MIGRATIONS.length, exportedAt: new Date().toISOString(), data };
    return JSON.stringify(b, null, 1);
  },

  parse(text: string): { backup: Backup | null; preview: BackupPreview } {
    const errors: string[] = [];
    let b: any;
    try {
      b = JSON.parse(text);
    } catch {
      return { backup: null, preview: { valid: false, errors: ['File is not valid JSON.'], counts: {} } };
    }
    if (b?.format !== BACKUP_FORMAT) errors.push('Not a Tution.ly backup file.');
    if (typeof b?.version !== 'number' || b.version > BACKUP_VERSION) errors.push('Backup was made by a newer app version.');
    const d = b?.data ?? {};
    for (const t of [...Object.keys(TABLES), 'settings']) if (!Array.isArray(d[t])) errors.push(`Missing section: ${t}`);
    if (!errors.length) {
      const ids = (t: Table) => new Set(d[t].map((r: any) => r.id));
      const st = ids('students');
      const cy = ids('billing_cycles');
      const pay = ids('payments');
      const intOk = (v: any) => Number.isInteger(v);
      d.students.forEach((s: any, i: number) => {
        if (!intOk(s.id) || typeof s.name !== 'string' || !s.name || !/^\d{4}-\d{2}-\d{2}$/.test(s.joining_date) || !intOk(s.monthly_fee))
          errors.push(`Student #${i + 1} is invalid.`);
      });
      d.billing_cycles.forEach((c: any, i: number) => {
        if (!st.has(c.student_id)) errors.push(`Billing cycle #${i + 1} references a missing student.`);
        if (!intOk(c.fee) || !intOk(c.amount_paid) || c.amount_paid > c.fee || c.amount_paid < 0) errors.push(`Billing cycle #${i + 1} has invalid amounts.`);
      });
      d.payments.forEach((p: any, i: number) => {
        if (!st.has(p.student_id) || !cy.has(p.cycle_id)) errors.push(`Payment #${i + 1} references missing records.`);
        if (!intOk(p.amount) || p.amount <= 0) errors.push(`Payment #${i + 1} has an invalid amount.`);
      });
      // Balances must equal the sum of their non-voided payments.
      const sums = new Map<number, number>();
      for (const p of d.payments) if (!p.voided_at) sums.set(p.cycle_id, (sums.get(p.cycle_id) ?? 0) + p.amount);
      for (const c of d.billing_cycles) if ((sums.get(c.id) ?? 0) !== c.amount_paid) errors.push(`Billing cycle ${c.id}: paid amount does not match its payments.`);
      d.sms_events.forEach((e: any, i: number) => {
        if (!st.has(e.student_id) || (e.cycle_id != null && !cy.has(e.cycle_id)) || (e.payment_id != null && !pay.has(e.payment_id)))
          errors.push(`SMS record #${i + 1} references missing records.`);
      });
    }
    const counts: Record<string, number> = {};
    for (const t of [...Object.keys(TABLES), 'settings']) counts[t] = Array.isArray(d[t]) ? d[t].length : 0;
    const preview = { valid: errors.length === 0, errors: errors.slice(0, 20), exportedAt: b?.exportedAt, counts };
    return { backup: preview.valid ? (b as Backup) : null, preview };
  },

  async currentCounts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const t of Object.keys(TABLES)) out[t] = (await db().query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n;
    return out;
  },

  /**
   * Replaces all app data with the backup in ONE transaction (all-or-nothing). Called only after the
   * teacher has previewed and explicitly confirmed. Pending SMS from the backup are cancelled so a restore
   * can never trigger old messages; device-only security settings are preserved.
   */
  async restore(b: Backup): Promise<void> {
    const stmts: Stmt[] = [
      { sql: 'DELETE FROM sms_events' },
      { sql: 'DELETE FROM payments' },
      { sql: 'DELETE FROM billing_cycles' },
      { sql: 'DELETE FROM students' },
      { sql: `DELETE FROM settings WHERE key NOT IN (${DEVICE_ONLY_KEYS.map(() => '?').join(',')})`, params: DEVICE_ONLY_KEYS },
    ];
    for (const t of Object.keys(TABLES) as Table[]) {
      const cols = TABLES[t];
      for (const r of b.data[t]) {
        const row = { ...r };
        if (t === 'sms_events' && (row.status === 'PENDING' || row.status === 'SENDING')) {
          // Unsent reminders are re-planned natively for future dates only; unsent confirmations are not replayed.
          if (row.type === 'REMINDER') continue;
          row.status = 'CANCELLED';
          row.failure_reason = 'Cancelled by backup restore';
        }
        stmts.push({ sql: `INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, params: cols.map(c => row[c] ?? null) });
      }
    }
    for (const s of b.data.settings) {
      if (s.key in DEFAULT_SETTINGS && !DEVICE_ONLY_KEYS.includes(s.key as any)) {
        stmts.push({ sql: 'INSERT INTO settings(key,value) VALUES(?,?)', params: [s.key, String(s.value)] });
      }
    }
    // Restored reminder automation only applies to future cycles.
    stmts.push({ sql: "UPDATE settings SET value=? WHERE key='reminders_enabled_at'", params: [String(Date.now())] });
    await db().transaction(stmts);
  },
};
