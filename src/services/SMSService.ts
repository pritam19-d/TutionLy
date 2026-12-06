import { Permission, PermissionsAndroid, Platform } from 'react-native';
import { db } from '../database/db';
import { settingsRepo, Settings } from '../database/repositories/settingsRepo';
import { NativeSms } from '../native';
import { SmsEvent, SmsStatus, SmsType } from '../types';
import { dataBus, runExternal } from './lifecycle';
import { renderTemplate, reminderValues, welcomeValues } from './templates';

export type SmsFilter = 'ALL' | 'REMINDER' | 'PAYMENT' | 'WELCOME' | 'SENT' | 'PENDING' | 'FAILED';

export const SMSService = {
  /** Requests SEND_SMS + READ_PHONE_STATE (SIM list) + notifications. Returns true when SMS can be sent. */
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    const perms: Permission[] = [PermissionsAndroid.PERMISSIONS.SEND_SMS, PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE];
    if (Number(Platform.Version) >= 33) perms.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    const res = await runExternal(() => PermissionsAndroid.requestMultiple(perms));
    return res[PermissionsAndroid.PERMISSIONS.SEND_SMS] === PermissionsAndroid.RESULTS.GRANTED;
  },

  status: () => NativeSms.status(),
  sims: () => NativeSms.getSims(),

  /** Enabling stamps the moment so no reminders are generated for cycles that ended before it. */
  async setEnabled(kind: SmsType, on: boolean) {
    if (on && !(await this.requestPermissions())) throw new Error('SMS permission was not granted. Enable it in Android settings to send SMS.');
    if (kind === 'REMINDER') {
      const s = await settingsRepo.all();
      await settingsRepo.set({ reminders_enabled: on ? '1' : '0', ...(on && s.reminders_enabled !== '1' ? { reminders_enabled_at: String(Date.now()) } : {}) });
    } else {
      await settingsRepo.set({ confirmations_enabled: on ? '1' : '0' });
    }
    await this.kick();
  },

  async saveSettings(values: Partial<Settings>) {
    await settingsRepo.set(values);
    await this.kick();
  },

  /** Runs native planning/dispatch now (also re-times pending reminders after settings changes). */
  async kick() {
    try {
      await NativeSms.runEngine();
    } catch {
      /* engine errors are recorded per event */
    }
  },

  async list(filter: SmsFilter = 'ALL', limit = 200): Promise<SmsEvent[]> {
    const where = {
      ALL: '1=1',
      REMINDER: "e.type='REMINDER'",
      PAYMENT: "e.type='PAYMENT'",
      WELCOME: "e.type='WELCOME'",
      SENT: "e.status IN ('SENT','DELIVERED')",
      PENDING: "e.status IN ('PENDING','SENDING')",
      FAILED: "e.status='FAILED'",
    }[filter];
    return db().query<SmsEvent>(
      `SELECT e.*, s.name AS student_name FROM sms_events e JOIN students s ON s.id=e.student_id
       WHERE ${where} ORDER BY CASE WHEN e.status IN ('PENDING','SENDING') THEN 0 ELSE 1 END, COALESCE(e.sent_at, e.scheduled_at) DESC LIMIT ?`,
      [limit],
    );
  },

  async get(id: number): Promise<SmsEvent | null> {
    return (await db().query<SmsEvent>('SELECT e.*, s.name AS student_name FROM sms_events e JOIN students s ON s.id=e.student_id WHERE e.id=?', [id]))[0] ?? null;
  },

  async stats() {
    const r = await db().query<{ status: SmsStatus; type: SmsType; n: number }>('SELECT status, type, COUNT(*) AS n FROM sms_events GROUP BY status, type');
    const sum = (f: (x: { status: SmsStatus; type: SmsType }) => boolean) => r.filter(f).reduce((a, x) => a + x.n, 0);
    return {
      total: sum(() => true),
      pending: sum(x => x.status === 'PENDING' || x.status === 'SENDING'),
      sent: sum(x => x.status === 'SENT' || x.status === 'DELIVERED'),
      delivered: sum(x => x.status === 'DELIVERED'),
      failed: sum(x => x.status === 'FAILED'),
      scheduledReminders: sum(x => x.type === 'REMINDER' && x.status === 'PENDING'),
    };
  },

  /** Manual retry: only FAILED events; the event keeps its unique key so it can never double-send. */
  async retry(id: number) {
    const r = await db().execute(
      `UPDATE sms_events SET status='PENDING', scheduled_at=?, failure_reason=NULL, parts_sent=0, parts_failed=0, parts_delivered=0, updated_at=?
       WHERE id=? AND status='FAILED'`,
      [Date.now(), Date.now(), id],
    );
    if (r.changes !== 1) throw new Error('Only failed messages can be retried.');
    const st = await NativeSms.status();
    if (!st.sendSms && !(await this.requestPermissions())) {
      await db().execute("UPDATE sms_events SET status='FAILED', failure_reason='SMS permission not granted', updated_at=? WHERE id=?", [Date.now(), id]);
      throw new Error('SMS permission was not granted.');
    }
    await this.kick();
  },

  async cancel(id: number) {
    const r = await db().execute("UPDATE sms_events SET status='CANCELLED', failure_reason='Cancelled by teacher', updated_at=? WHERE id=? AND status='PENDING'", [Date.now(), id]);
    if (r.changes !== 1) throw new Error('Only pending messages can be cancelled.');
  },

  /** Text a pending reminder would have if sent now (financial – call only when unlocked). */
  async previewReminder(e: SmsEvent): Promise<string> {
    if (e.message) return e.message;
    if (e.type !== 'REMINDER' || !e.cycle_id) return '';
    const s = await settingsRepo.all();
    const row = (
      await db().query<any>(
        `SELECT st.name, st.parent_name, c.fee, c.amount_paid, c.due_date, c.start_date, c.end_date,
          (SELECT COALESCE(SUM(fee-amount_paid),0) FROM billing_cycles WHERE student_id=c.student_id AND id<>c.id AND start_date<=date('now','localtime')) AS prev
         FROM billing_cycles c JOIN students st ON st.id=c.student_id WHERE c.id=?`,
        [e.cycle_id],
      )
    )[0];
    if (!row) return '';
    return renderTemplate(
      s.reminder_template,
      reminderValues({
        student: row.name, parent: row.parent_name, fee: row.fee, previous: row.prev, thisOutstanding: row.fee - row.amount_paid,
        due: row.due_date, start: row.start_date, end: row.end_date, teacher: s.teacher_name, center: s.center_name,
      }),
    );
  },

  /**
   * Welcome SMS for a newly added student: goes to the parent's number (student's number if no parent number).
   * Returns null when there is no number or a welcome message already exists for this student.
   */
  async welcomePreview(studentId: number): Promise<{ to: string; name: string; message: string } | null> {
    const st = (await db().query<any>('SELECT name, parent_name, parent_phone, student_phone, joining_date, monthly_fee FROM students WHERE id=?', [studentId]))[0];
    if (!st) return null;
    const to = (st.parent_phone || '').trim() || (st.student_phone || '').trim();
    if (!to) return null;
    const exists = await db().query('SELECT 1 FROM sms_events WHERE event_key=?', [`WEL:${studentId}`]);
    if (exists.length) return null;
    const s = await settingsRepo.all();
    const message = renderTemplate(
      s.welcome_template,
      welcomeValues({ student: st.name, parent: st.parent_name, fee: st.monthly_fee, joining: st.joining_date, center: s.center_name, teacher: s.teacher_name }),
    );
    return { to, name: (st.parent_phone || '').trim() ? st.parent_name || 'Parent' : st.name, message };
  },

  /** Queues the welcome SMS (once per student; the unique key prevents duplicates) and sends it now. */
  async sendWelcome(studentId: number, message: string): Promise<boolean> {
    const st = await NativeSms.status();
    if (!st.sendSms && !(await this.requestPermissions())) throw new Error('SMS permission was not granted. Enable it in Android settings to send SMS.');
    const t = Date.now();
    const r = await db().execute(
      `INSERT OR IGNORE INTO sms_events(event_key, type, student_id, message, status, scheduled_at, created_at, updated_at)
       VALUES(?, 'WELCOME', ?, ?, 'PENDING', ?, ?, ?)`,
      [`WEL:${studentId}`, studentId, message, t, t, t],
    );
    if (r.changes !== 1) return false;
    await this.kick();
    return true;
  },

  async upcomingReminders(limit = 5) {
    return db().query<SmsEvent>(
      `SELECT e.*, s.name AS student_name FROM sms_events e JOIN students s ON s.id=e.student_id
       WHERE e.type='REMINDER' AND e.status='PENDING' ORDER BY e.scheduled_at ASC LIMIT ?`,
      [limit],
    );
  },
};

/**
 * UI refresh only (not scheduling): native receivers update sms_events outside JS, so while the app is
 * open and unlocked we poll a cheap change signature (no message content) and notify screens when it moves.
 */
export function watchSmsChanges(intervalMs = 4000): () => void {
  let last = '';
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const [r] = await db().query<{ c: number; u: number }>('SELECT COUNT(*) AS c, COALESCE(MAX(updated_at),0) AS u FROM sms_events');
      const sig = `${r?.c}:${r?.u}`;
      if (last && sig !== last) dataBus.emit();
      last = sig;
    } catch {
      // ignore: database may be busy
    } finally {
      busy = false;
    }
  };
  tick();
  const h = setInterval(tick, intervalMs);
  return () => clearInterval(h);
}
