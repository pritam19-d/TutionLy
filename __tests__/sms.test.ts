import { setDb } from '../src/database/db';
import { migrate } from '../src/database/migrations';
import { REMINDER_TEMPLATE, settingsRepo } from '../src/database/repositories/settingsRepo';
import { studentRepo } from '../src/database/repositories/studentRepo';
import { SMSService } from '../src/services/SMSService';
import { reminderValues, renderTemplate } from '../src/services/templates';
import { addCycle, createTestDb, STUDENT } from './helpers/sqliteDb';

const mockRunEngine = jest.fn(() => Promise.resolve(0));
const mockStatus = jest.fn(() => Promise.resolve({ telephony: true, sendSms: true, phoneState: true }));
jest.mock('../src/native', () => ({
  NativeSms: { runEngine: (...a: any[]) => (mockRunEngine as any)(...a), status: (...a: any[]) => (mockStatus as any)(...a), getSims: jest.fn(() => Promise.resolve([])) },
}));

let db: ReturnType<typeof createTestDb>;
let sid: number;
let cid: number;
beforeEach(async () => {
  db = createTestDb();
  setDb(db);
  await migrate();
  sid = await studentRepo.create(STUDENT);
  cid = await addCycle(db, sid, 0, '2026-11-25', '2026-12-24', 1500);
  mockRunEngine.mockClear();
});

const insertEvent = (key: string, st: string, type = 'REMINDER') =>
  db.execute(
    'INSERT INTO sms_events(event_key,type,student_id,cycle_id,status,scheduled_at,created_at,updated_at,failure_reason) VALUES(?,?,?,?,?,?,?,?,?)',
    [key, type, sid, cid, st, Date.now(), Date.now(), Date.now(), st === 'FAILED' ? 'Radio off (airplane mode?)' : null],
  );

test('monthly reminder template renders the example message', () => {
  const msg = renderTemplate(REMINDER_TEMPLATE, reminderValues({
    student: 'Aarav', parent: 'Rajesh', fee: 1500, previous: 500, thisOutstanding: 1500, due: '2026-12-25', start: '2026-11-25', end: '2026-12-24', teacher: 'Arindam',
  }));
  expect(msg).toBe('Dear Rajesh, Aarav has completed another month of tuition. Monthly fee: ₹1,500. Previous outstanding balance: ₹500. Kindly make the payment. Thank you. - Arindam');
  expect(renderTemplate('{unknown} {student_name}', { student_name: 'A' })).toBe('{unknown} A');
});

test('reminder event keys are unique per billing cycle (no duplicate reminders)', async () => {
  await insertEvent(`REM:${cid}`, 'PENDING');
  await db.execute(`INSERT OR IGNORE INTO sms_events(event_key,type,student_id,cycle_id,status,scheduled_at,created_at,updated_at) VALUES('REM:${cid}','REMINDER',?,?,'PENDING',0,0,0)`, [sid, cid]);
  expect(await db.query('SELECT COUNT(*) AS n FROM sms_events')).toEqual([{ n: 1 }]);
});

test('failed message retry resets it to PENDING and triggers native dispatch', async () => {
  const { insertId } = await insertEvent('PAY:x', 'FAILED', 'PAYMENT');
  await SMSService.retry(insertId);
  expect(await db.query('SELECT status, failure_reason FROM sms_events')).toEqual([{ status: 'PENDING', failure_reason: null }]);
  expect(mockRunEngine).toHaveBeenCalled();
});

test('only FAILED messages can be retried; only PENDING can be cancelled', async () => {
  const sent = await insertEvent('A', 'SENT');
  await expect(SMSService.retry(sent.insertId)).rejects.toThrow(/Only failed/);
  await expect(SMSService.cancel(sent.insertId)).rejects.toThrow(/Only pending/);
  const p = await insertEvent('B', 'PENDING');
  await SMSService.cancel(p.insertId);
  expect((await SMSService.get(p.insertId))?.status).toBe('CANCELLED');
});

test('retry without SMS permission keeps the message FAILED', async () => {
  mockStatus.mockResolvedValueOnce({ telephony: true, sendSms: false, phoneState: false });
  jest.spyOn(SMSService, 'requestPermissions').mockResolvedValueOnce(false);
  const f = await insertEvent('C', 'FAILED');
  await expect(SMSService.retry(f.insertId)).rejects.toThrow(/permission/);
  expect((await SMSService.get(f.insertId))?.status).toBe('FAILED');
});

test('stats and filters', async () => {
  await insertEvent('1', 'PENDING');
  await insertEvent('2', 'SENT');
  await insertEvent('3', 'DELIVERED', 'PAYMENT');
  await insertEvent('4', 'FAILED', 'PAYMENT');
  expect(await SMSService.stats()).toEqual({ total: 4, pending: 1, sent: 2, delivered: 1, failed: 1, scheduledReminders: 1 });
  expect((await SMSService.list('PAYMENT')).length).toBe(2);
  expect((await SMSService.list('SENT')).length).toBe(2);
  expect((await SMSService.list('FAILED'))[0].failure_reason).toMatch(/airplane/);
});

test('enabling reminders stamps reminders_enabled_at (no back-dated reminders)', async () => {
  jest.spyOn(SMSService, 'requestPermissions').mockResolvedValue(true);
  const before = Date.now();
  await SMSService.setEnabled('REMINDER', true);
  const s = await settingsRepo.all();
  expect(s.reminders_enabled).toBe('1');
  expect(Number(s.reminders_enabled_at)).toBeGreaterThanOrEqual(before);
  await SMSService.setEnabled('PAYMENT', true);
  expect((await settingsRepo.all()).confirmations_enabled).toBe('1');
});

test('enabling SMS fails cleanly when permission is denied', async () => {
  jest.spyOn(SMSService, 'requestPermissions').mockResolvedValue(false);
  await expect(SMSService.setEnabled('PAYMENT', true)).rejects.toThrow(/permission/);
  expect((await settingsRepo.all()).confirmations_enabled).toBe('0');
});

test('reminder preview uses the live balance (previous cycles only for {balance})', async () => {
  await addCycle(db, sid, 1, '2026-12-25', '2027-01-24', 1500);
  await settingsRepo.set({ teacher_name: 'T' });
  const ev = { id: 1, type: 'REMINDER', cycle_id: cid + 1, message: null } as any;
  const text = await SMSService.previewReminder(ev);
  expect(text).toContain('Monthly fee: ₹1,500. Previous outstanding balance: ₹1,500.');
});

describe('welcome SMS', () => {
  test('migration v2 keeps existing SMS rows and accepts the WELCOME type', async () => {
    await insertEvent('PAY:x', 'SENT', 'PAYMENT');
    // Re-run v2 over existing data (simulates upgrading an installed v1 database).
    await db.execute('DELETE FROM schema_migrations WHERE version=2');
    await migrate();
    const rows = await db.query<any>('SELECT event_key, type, status FROM sms_events');
    expect(rows).toEqual([{ event_key: 'PAY:x', type: 'PAYMENT', status: 'SENT' }]);
    await insertEvent('WEL:1', 'PENDING', 'WELCOME');
    await expect(insertEvent('BAD:1', 'PENDING', 'OTHER')).rejects.toThrow();
  });

  test('preview addresses the parent and renders the default template', async () => {
    await settingsRepo.set({ teacher_name: 'Arindam' });
    const p = await SMSService.welcomePreview(sid);
    expect(p).toEqual({
      to: '9876543211',
      name: 'Rajesh',
      message: 'Dear Rajesh, welcome! Aarav Sharma has been enrolled for tuition from 25 Nov 2026. Monthly fee: ₹1,500. For any queries, feel free to contact me. Thank you. - Arindam',
    });
  });

  test('falls back to the student number when there is no parent number', async () => {
    const id = await studentRepo.create({ ...STUDENT, name: 'Riya', parent_name: '', parent_phone: '' });
    const p = await SMSService.welcomePreview(id);
    expect(p?.to).toBe('9876543210');
    expect(p?.name).toBe('Riya');
    expect(p?.message.startsWith('Dear Parent,')).toBe(true);
  });

  test('is queued once per student and triggers the native engine', async () => {
    const p = (await SMSService.welcomePreview(sid))!;
    expect(await SMSService.sendWelcome(sid, p.message)).toBe(true);
    expect(mockRunEngine).toHaveBeenCalledTimes(1);
    expect(await SMSService.sendWelcome(sid, p.message)).toBe(false);
    const rows = await db.query<any>("SELECT type, status, message, cycle_id FROM sms_events WHERE event_key=?", [`WEL:${sid}`]);
    expect(rows).toEqual([{ type: 'WELCOME', status: 'PENDING', message: p.message, cycle_id: null }]);
    expect(await SMSService.welcomePreview(sid)).toBeNull();
  });

  test('is not sent without SMS permission', async () => {
    mockStatus.mockResolvedValueOnce({ telephony: true, sendSms: false, phoneState: false });
    const spy = jest.spyOn(SMSService, 'requestPermissions').mockResolvedValueOnce(false);
    await expect(SMSService.sendWelcome(sid, 'hi')).rejects.toThrow('permission');
    expect((await db.query('SELECT 1 FROM sms_events')).length).toBe(0);
    spy.mockRestore();
  });
});

test('contact numbers are cleaned to 10 digits', () => {
  const { phoneFromContact } = require('../src/utils/validation');
  expect(phoneFromContact('+91 98765-43210')).toBe('9876543210');
  expect(phoneFromContact('098765 43210')).toBe('9876543210');
  expect(phoneFromContact('(987) 654-3210')).toBe('9876543210');
  expect(phoneFromContact('12345')).toBe('12345');
});

describe('center_name placeholder', () => {
  const { reminderValues, confirmationValues, renderTemplate, REMINDER_PLACEHOLDERS, CONFIRMATION_PLACEHOLDERS } = require('../src/services/templates');
  const base = { student: 'A', parent: 'P', teacher: 'Pritam', start: '2026-10-01', end: '2026-10-31' };
  test('available in reminder and confirmation templates; falls back to the teacher name', () => {
    expect(REMINDER_PLACEHOLDERS).toContain('center_name');
    expect(CONFIRMATION_PLACEHOLDERS).toContain('center_name');
    const r = reminderValues({ ...base, fee: 100, previous: 0, thisOutstanding: 100, due: '2026-11-01', center: 'Bright Minds' });
    expect(renderTemplate('- {center_name}', r)).toBe('- Bright Minds');
    const c = confirmationValues({ ...base, paid: 100, fee: 100, remaining: 0, totalOutstanding: 0, date: '2026-10-05', method: 'Cash' });
    expect(renderTemplate('- {center_name}', c)).toBe('- Pritam');
  });
});
