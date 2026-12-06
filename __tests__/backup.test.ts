import { setDb } from '../src/database/db';
import { migrate } from '../src/database/migrations';
import { settingsRepo } from '../src/database/repositories/settingsRepo';
import { studentRepo } from '../src/database/repositories/studentRepo';
import { BackupService } from '../src/services/BackupService';
import { PaymentService, setAfterPaymentHook } from '../src/services/PaymentService';
import { addCycle, createTestDb, STUDENT } from './helpers/sqliteDb';

jest.mock('../src/native', () => ({ NativeSms: { runEngine: jest.fn() } }));

async function seed() {
  const db = createTestDb();
  setDb(db);
  await migrate();
  setAfterPaymentHook(() => {});
  await settingsRepo.set({ teacher_name: 'Arindam', confirmations_enabled: '1', app_lock_timeout: '300' });
  const sid = await studentRepo.create(STUDENT);
  const cid = await addCycle(db, sid, 0, '2026-11-25', '2026-12-24', 1500);
  await PaymentService.record({ cycleId: cid, amount: 500, date: '2026-12-01', method: 'UPI' });
  await db.execute("INSERT INTO sms_events(event_key,type,student_id,cycle_id,status,scheduled_at,created_at,updated_at) VALUES('REM:1','REMINDER',?,?,'PENDING',0,0,0)", [sid, cid]);
  return db;
}

test('export → validate → restore round-trip preserves records and integrity', async () => {
  await seed();
  const json = await BackupService.export();
  const parsed = BackupService.parse(json);
  expect(parsed.preview.valid).toBe(true);
  expect(parsed.preview.counts).toMatchObject({ students: 1, billing_cycles: 1, payments: 1, sms_events: 2 });
  expect(json).not.toMatch(/app_lock_timeout/); // device security settings never exported

  const target = createTestDb();
  setDb(target);
  await migrate();
  await settingsRepo.set({ app_lock_timeout: '30' });
  await studentRepo.create({ ...STUDENT, name: 'Will be replaced' });
  await BackupService.restore(parsed.backup!);

  expect((await target.query('SELECT name FROM students')).map((r: any) => r.name)).toEqual(['Aarav Sharma']);
  expect(await target.query('SELECT amount_paid, status FROM billing_cycles')).toEqual([{ amount_paid: 500, status: 'PARTIAL' }]);
  expect(await target.query('SELECT amount, method FROM payments')).toEqual([{ amount: 500, method: 'UPI' }]);
  const s = await settingsRepo.all();
  expect(s.teacher_name).toBe('Arindam');
  expect(s.app_lock_timeout).toBe('30'); // kept from this device
  // Unsent messages are never replayed: pending confirmation cancelled, pending reminder dropped for re-planning.
  expect(await target.query('SELECT type, status FROM sms_events')).toEqual([{ type: 'PAYMENT', status: 'CANCELLED' }]);
});

test('validation rejects foreign files and broken references / balances', () => {
  expect(BackupService.parse('not json').preview.valid).toBe(false);
  expect(BackupService.parse('{"format":"other"}').preview.errors[0]).toMatch(/Not a Tution.ly/);
  const base = {
    format: 'tutionly-backup', version: 1, schema: 1, exportedAt: '',
    data: {
      students: [{ id: 1, name: 'A', joining_date: '2026-01-01', monthly_fee: 100 }],
      billing_cycles: [{ id: 1, student_id: 1, fee: 100, amount_paid: 50 }],
      payments: [{ id: 1, student_id: 1, cycle_id: 1, amount: 40 }],
      sms_events: [{ id: 1, student_id: 9 }],
      settings: [],
    },
  };
  const r = BackupService.parse(JSON.stringify(base));
  expect(r.preview.valid).toBe(false);
  expect(r.preview.errors.join(' ')).toMatch(/does not match its payments/);
  expect(r.preview.errors.join(' ')).toMatch(/SMS record #1 references missing/);
  expect(r.backup).toBeNull();
});

test('a failing restore changes nothing (single transaction)', async () => {
  const db = await seed();
  const json = JSON.parse(await BackupService.export());
  json.data.payments.push({ ...json.data.payments[0] }); // duplicate primary key → INSERT fails
  await expect(BackupService.restore(json)).rejects.toThrow();
  expect(await db.query('SELECT COUNT(*) AS n FROM students')).toEqual([{ n: 1 }]);
  expect(await db.query('SELECT COUNT(*) AS n FROM payments')).toEqual([{ n: 1 }]);
});
