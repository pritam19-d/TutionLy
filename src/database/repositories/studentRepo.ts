import { db } from '../db';
import { Student, StudentInput } from '../../types';
import { todayISO } from '../../utils/date';

const STUDENT_COLS = `id, name, parent_name, student_phone, parent_phone, joining_date, address, notes, status,
  billing_resume_from, paused_at, sms_reminders, sms_confirmations, recipient_pref, archived_at, created_at, updated_at`;

export type StudentFilter = 'ALL' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
export type StudentSort = 'name' | 'joining_desc' | 'joining_asc' | 'fee_desc' | 'fee_asc';

const clean = (p: string) => p.replace(/[\s-]/g, '');

export const studentRepo = {
  /** Returns non-financial columns only. Sorting by fee happens in SQL without exposing the fee. */
  async list(opts: { search?: string; filter?: StudentFilter; sort?: StudentSort } = {}): Promise<Student[]> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    const f = opts.filter ?? 'ALL';
    where.push(f === 'ARCHIVED' ? 'archived_at IS NOT NULL' : 'archived_at IS NULL');
    if (f === 'ACTIVE' || f === 'PAUSED') {
      where.push('status = ?');
      params.push(f);
    }
    const q = opts.search?.trim();
    if (q) {
      const digits = q.replace(/\D/g, '');
      if (digits.length >= 3) {
        where.push("(name LIKE ? OR REPLACE(student_phone,' ','') LIKE ? OR REPLACE(parent_phone,' ','') LIKE ? OR parent_name LIKE ?)");
        params.push(`%${q}%`, `%${digits}%`, `%${digits}%`, `%${q}%`);
      } else {
        where.push('(name LIKE ? OR parent_name LIKE ?)');
        params.push(`%${q}%`, `%${q}%`);
      }
    }
    const order = {
      name: 'name COLLATE NOCASE ASC',
      joining_desc: 'joining_date DESC, id DESC',
      joining_asc: 'joining_date ASC, id ASC',
      fee_desc: 'monthly_fee DESC, name',
      fee_asc: 'monthly_fee ASC, name',
    }[opts.sort ?? 'name'];
    return db().query<Student>(`SELECT ${STUDENT_COLS} FROM students WHERE ${where.join(' AND ')} ORDER BY ${order}`, params);
  },

  async get(id: number): Promise<Student | null> {
    const r = await db().query<Student>(`SELECT ${STUDENT_COLS} FROM students WHERE id = ?`, [id]);
    return r[0] ?? null;
  },

  /** Financial: only call from code paths guarded by the financial privacy lock. */
  async getFee(id: number): Promise<number> {
    const r = await db().query<{ monthly_fee: number }>('SELECT monthly_fee FROM students WHERE id = ?', [id]);
    return r[0]?.monthly_fee ?? 0;
  },

  async create(s: StudentInput): Promise<number> {
    const t = Date.now();
    const r = await db().execute(
      `INSERT INTO students(name, parent_name, student_phone, parent_phone, joining_date, monthly_fee, address, notes, status,
        billing_resume_from, sms_reminders, sms_confirmations, recipient_pref, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?,?,?)`,
      [s.name.trim(), s.parent_name.trim(), clean(s.student_phone), clean(s.parent_phone), s.joining_date, s.monthly_fee,
        s.address.trim(), s.notes.trim(), s.joining_date, s.sms_reminders ? 1 : 0, s.sms_confirmations ? 1 : 0, s.recipient_pref, t, t],
    );
    return r.insertId;
  },

  /** True when the joining date may still change (no payments and no SMS actually sent). */
  async joiningDateEditable(id: number): Promise<boolean> {
    const r = await db().query<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM payments WHERE student_id = ?) +
              (SELECT COUNT(*) FROM sms_events WHERE student_id = ? AND status NOT IN ('PENDING','CANCELLED')) AS n`,
      [id, id],
    );
    return (r[0]?.n ?? 0) === 0;
  },

  /**
   * Fee changes apply to cycles generated after the change (existing cycles keep their fee).
   * A joining-date change is only allowed before any payment/SMS and regenerates the cycles.
   */
  async update(id: number, s: StudentInput): Promise<void> {
    const current = await this.get(id);
    if (!current) throw new Error('Student not found');
    const t = Date.now();
    const stmts: { sql: string; params: any[]; expect?: 'one'; error?: string }[] = [];
    if (current.joining_date !== s.joining_date) {
      if (!(await this.joiningDateEditable(id))) throw new Error('Joining date cannot be changed after payments or SMS exist for this student.');
      stmts.push(
        { sql: 'DELETE FROM sms_events WHERE student_id = ?', params: [id] },
        { sql: 'DELETE FROM billing_cycles WHERE student_id = ?', params: [id] },
      );
    }
    stmts.push({
      sql: `UPDATE students SET name=?, parent_name=?, student_phone=?, parent_phone=?, joining_date=?, monthly_fee=?, address=?, notes=?,
              sms_reminders=?, sms_confirmations=?, recipient_pref=?, updated_at=?,
              billing_resume_from = CASE WHEN joining_date <> ? THEN ? ELSE billing_resume_from END
            WHERE id=?`,
      params: [s.name.trim(), s.parent_name.trim(), clean(s.student_phone), clean(s.parent_phone), s.joining_date, s.monthly_fee,
        s.address.trim(), s.notes.trim(), s.sms_reminders ? 1 : 0, s.sms_confirmations ? 1 : 0, s.recipient_pref, t,
        s.joining_date, s.joining_date, id],
      expect: 'one',
      error: 'Student not found',
    });
    await db().transaction(stmts);
  },

  async pause(id: number, date = todayISO()): Promise<void> {
    await db().execute("UPDATE students SET status='PAUSED', paused_at=?, updated_at=? WHERE id=? AND status='ACTIVE'", [date, Date.now(), id]);
  },

  /** Resume policy: billing restarts at the first anniversary on/after the resume date; paused months are not charged. */
  async resume(id: number, date = todayISO()): Promise<void> {
    await db().execute(
      "UPDATE students SET status='ACTIVE', paused_at=NULL, billing_resume_from=?, updated_at=? WHERE id=? AND status='PAUSED'",
      [date, Date.now(), id],
    );
  },

  async setSmsFlags(id: number, reminders: boolean, confirmations: boolean) {
    await db().execute('UPDATE students SET sms_reminders=?, sms_confirmations=?, updated_at=? WHERE id=?', [reminders ? 1 : 0, confirmations ? 1 : 0, Date.now(), id]);
  },

  /** Soft delete: keeps all billing, payment and SMS history. */
  async archive(id: number): Promise<void> {
    const t = Date.now();
    await db().transaction([
      { sql: 'UPDATE students SET archived_at=?, updated_at=? WHERE id=?', params: [t, t, id], expect: 'one' },
      { sql: "UPDATE sms_events SET status='CANCELLED', failure_reason='Student archived', updated_at=? WHERE student_id=? AND status='PENDING'", params: [t, id] },
    ]);
  },

  async unarchive(id: number): Promise<void> {
    await db().execute('UPDATE students SET archived_at=NULL, updated_at=? WHERE id=?', [Date.now(), id]);
  },

  async hasHistory(id: number): Promise<boolean> {
    const r = await db().query<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM billing_cycles WHERE student_id=?) + (SELECT COUNT(*) FROM payments WHERE student_id=?)
        + (SELECT COUNT(*) FROM sms_events WHERE student_id=?) AS n`,
      [id, id, id],
    );
    return (r[0]?.n ?? 0) > 0;
  },

  /** Hard delete is only permitted for students without any history (e.g. created by mistake). */
  async deletePermanently(id: number): Promise<void> {
    if (await this.hasHistory(id)) throw new Error('This student has billing history. Archive instead to keep records.');
    await db().execute('DELETE FROM students WHERE id=?', [id]);
  },
};
