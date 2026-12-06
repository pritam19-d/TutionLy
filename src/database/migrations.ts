import { db } from './db';

/**
 * Schema owned by TypeScript; the native layer (Kotlin worker/receivers) uses the same tables.
 * Amounts are whole rupees (INTEGER). Dates are 'YYYY-MM-DD'. Timestamps are epoch ms.
 * Append new migrations; never edit an applied one.
 */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_name TEXT NOT NULL DEFAULT '',
      student_phone TEXT NOT NULL DEFAULT '',
      parent_phone TEXT NOT NULL DEFAULT '',
      joining_date TEXT NOT NULL,
      monthly_fee INTEGER NOT NULL CHECK (monthly_fee >= 0),
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED')),
      billing_resume_from TEXT NOT NULL,
      paused_at TEXT,
      sms_reminders INTEGER NOT NULL DEFAULT 1,
      sms_confirmations INTEGER NOT NULL DEFAULT 1,
      recipient_pref TEXT NOT NULL DEFAULT 'DEFAULT' CHECK (recipient_pref IN ('DEFAULT','PARENT','STUDENT')),
      archived_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_students_name ON students(name)`,
    `CREATE INDEX IF NOT EXISTS idx_students_status ON students(status, archived_at)`,
    `CREATE TABLE IF NOT EXISTS billing_cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      cycle_index INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      fee INTEGER NOT NULL CHECK (fee >= 0),
      amount_paid INTEGER NOT NULL DEFAULT 0 CHECK (amount_paid >= 0 AND amount_paid <= fee),
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID','PARTIAL','PAID')),
      created_at INTEGER NOT NULL,
      UNIQUE (student_id, cycle_index)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_cycles_student ON billing_cycles(student_id, start_date)`,
    `CREATE INDEX IF NOT EXISTS idx_cycles_dates ON billing_cycles(start_date, end_date, status)`,
    `CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      cycle_id INTEGER NOT NULL REFERENCES billing_cycles(id) ON DELETE RESTRICT,
      amount INTEGER NOT NULL CHECK (amount > 0),
      payment_date TEXT NOT NULL,
      method TEXT NOT NULL CHECK (method IN ('CASH','UPI','BANK','OTHER')),
      notes TEXT NOT NULL DEFAULT '',
      voided_at INTEGER,
      void_reason TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_payments_cycle ON payments(cycle_id)`,
    `CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date)`,
    `CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id)`,
    `CREATE TABLE IF NOT EXISTS sms_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('REMINDER','PAYMENT')),
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      cycle_id INTEGER REFERENCES billing_cycles(id) ON DELETE RESTRICT,
      payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT,
      recipient TEXT,
      message TEXT,
      sim_used TEXT,
      status TEXT NOT NULL CHECK (status IN ('PENDING','SENDING','SENT','DELIVERED','FAILED','CANCELLED')),
      failure_reason TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      parts_total INTEGER NOT NULL DEFAULT 0,
      parts_sent INTEGER NOT NULL DEFAULT 0,
      parts_failed INTEGER NOT NULL DEFAULT 0,
      parts_delivered INTEGER NOT NULL DEFAULT 0,
      scheduled_at INTEGER NOT NULL,
      sent_at INTEGER,
      delivered_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sms_status ON sms_events(status, scheduled_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sms_type ON sms_events(type, created_at)`,
  ],
  // v2: welcome SMS type. SQLite cannot alter a CHECK constraint, so the table is rebuilt (nothing references it).
  [
    `CREATE TABLE sms_events_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('REMINDER','PAYMENT','WELCOME')),
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      cycle_id INTEGER REFERENCES billing_cycles(id) ON DELETE RESTRICT,
      payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT,
      recipient TEXT,
      message TEXT,
      sim_used TEXT,
      status TEXT NOT NULL CHECK (status IN ('PENDING','SENDING','SENT','DELIVERED','FAILED','CANCELLED')),
      failure_reason TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      parts_total INTEGER NOT NULL DEFAULT 0,
      parts_sent INTEGER NOT NULL DEFAULT 0,
      parts_failed INTEGER NOT NULL DEFAULT 0,
      parts_delivered INTEGER NOT NULL DEFAULT 0,
      scheduled_at INTEGER NOT NULL,
      sent_at INTEGER,
      delivered_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `INSERT INTO sms_events_v2 SELECT id, event_key, type, student_id, cycle_id, payment_id, recipient, message, sim_used, status,
      failure_reason, attempts, parts_total, parts_sent, parts_failed, parts_delivered, scheduled_at, sent_at, delivered_at, created_at, updated_at
      FROM sms_events`,
    `DROP TABLE sms_events`,
    `ALTER TABLE sms_events_v2 RENAME TO sms_events`,
    `CREATE INDEX IF NOT EXISTS idx_sms_status ON sms_events(status, scheduled_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sms_type ON sms_events(type, created_at)`,
  ],
  // v3: advance payments. One payment spanning several months is stored as one row per cycle sharing group_uid.
  [
    `ALTER TABLE payments ADD COLUMN group_uid TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_payments_group ON payments(group_uid)`,
  ],
];

export async function migrate(): Promise<void> {
  const d = db();
  await d.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const rows = await d.query<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  const currentVersion = rows[0]?.v ?? 0;
  for (let v = currentVersion + 1; v <= MIGRATIONS.length; v++) {
    await d.transaction([
      ...MIGRATIONS[v - 1].map(sql => ({ sql })),
      { sql: 'INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)', params: [v, Date.now()] },
    ]);
  }
}
