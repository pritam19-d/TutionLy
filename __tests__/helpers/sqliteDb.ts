import { ExpectationError, SqlDb, Stmt } from '../../src/database/db';

/** In-memory SQLite (Node's built-in node:sqlite) with the same semantics as the native DbModule. */
export function createTestDb(): SqlDb & { raw: any } {
  const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const run = (sql: string, params: any[] = []) => {
    const r = raw.prepare(sql).run(...params);
    return { changes: Number(r.changes), insertId: Number(r.lastInsertRowid) };
  };
  return {
    raw,
    async query(sql, params = []) {
      return raw.prepare(sql).all(...params).map((r: any) => ({ ...r }));
    },
    async execute(sql, params = []) {
      return run(sql, params);
    },
    async transaction(stmts: Stmt[]) {
      raw.exec('BEGIN');
      try {
        const out = stmts.map((s, i) => {
          const r = run(s.sql, s.params ?? []);
          if ((s.expect === 'one' && r.changes !== 1) || (s.expect === 'some' && r.changes < 1)) {
            throw new ExpectationError(s.error ?? `Statement ${i + 1} affected ${r.changes} rows`);
          }
          return r;
        });
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

/** Inserts a cycle directly (generation itself is native Kotlin, tested by JUnit). */
export async function addCycle(db: SqlDb, studentId: number, index: number, start: string, end: string, fee: number) {
  const r = await db.execute(
    "INSERT INTO billing_cycles(student_id,cycle_index,start_date,end_date,due_date,fee,amount_paid,status,created_at) VALUES(?,?,?,?,date(?,'+1 day'),?,0,'UNPAID',?)",
    [studentId, index, start, end, end, fee, Date.now()],
  );
  return r.insertId;
}

export const STUDENT = {
  name: 'Aarav Sharma', parent_name: 'Rajesh', student_phone: '9876543210', parent_phone: '9876543211', joining_date: '2026-11-25',
  monthly_fee: 1500, address: '', notes: '', sms_reminders: true, sms_confirmations: true, recipient_pref: 'DEFAULT' as const,
};
