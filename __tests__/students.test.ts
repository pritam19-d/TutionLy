import { setDb } from '../src/database/db';
import { migrate } from '../src/database/migrations';
import { studentRepo } from '../src/database/repositories/studentRepo';
import { PaymentService, setAfterPaymentHook } from '../src/services/PaymentService';
import { validateStudent, isValidMobile } from '../src/utils/validation';
import { addCycle, createTestDb, STUDENT } from './helpers/sqliteDb';

jest.mock('../src/native', () => ({ NativeSms: { runEngine: jest.fn() } }));

let db: ReturnType<typeof createTestDb>;
beforeEach(async () => {
  db = createTestDb();
  setDb(db);
  await migrate();
  setAfterPaymentHook(() => {});
});

test('migrations are idempotent', async () => {
  await migrate();
  expect(await db.query('SELECT version FROM schema_migrations')).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }]);
});

test('create, read, update; list never returns the fee column', async () => {
  const id = await studentRepo.create(STUDENT);
  const s = await studentRepo.get(id);
  expect(s).toMatchObject({ name: 'Aarav Sharma', status: 'ACTIVE', billing_resume_from: '2026-11-25' });
  expect(s).not.toHaveProperty('monthly_fee');
  await studentRepo.update(id, { ...STUDENT, name: 'Aarav S', monthly_fee: 1800 });
  expect((await studentRepo.get(id))?.name).toBe('Aarav S');
  expect(await studentRepo.getFee(id)).toBe(1800);
  const list = await studentRepo.list();
  expect(list[0]).not.toHaveProperty('monthly_fee');
});

test('search by name, parent and phone; filter and sort', async () => {
  const a = await studentRepo.create(STUDENT);
  const b = await studentRepo.create({ ...STUDENT, name: 'Ananya Das', parent_name: 'Moumita', parent_phone: '9000011111', student_phone: '', joining_date: '2026-10-01', monthly_fee: 900 });
  await studentRepo.pause(b);
  expect((await studentRepo.list({ search: 'anan' })).map(s => s.id)).toEqual([b]);
  expect((await studentRepo.list({ search: '90000' })).map(s => s.id)).toEqual([b]);
  expect((await studentRepo.list({ search: 'Raj' })).map(s => s.id)).toEqual([a]);
  expect((await studentRepo.list({ filter: 'PAUSED' })).map(s => s.id)).toEqual([b]);
  expect((await studentRepo.list({ filter: 'ACTIVE' })).map(s => s.id)).toEqual([a]);
  expect((await studentRepo.list({ sort: 'joining_asc' })).map(s => s.id)).toEqual([b, a]);
  expect((await studentRepo.list({ sort: 'fee_desc' })).map(s => s.id)).toEqual([a, b]);
});

test('pause / resume sets the resume anchor', async () => {
  const id = await studentRepo.create(STUDENT);
  await studentRepo.pause(id, '2026-12-10');
  expect(await studentRepo.get(id)).toMatchObject({ status: 'PAUSED', paused_at: '2026-12-10' });
  await studentRepo.resume(id, '2027-02-03');
  expect(await studentRepo.get(id)).toMatchObject({ status: 'ACTIVE', paused_at: null, billing_resume_from: '2027-02-03' });
});

test('archive keeps history; hard delete only without history', async () => {
  const id = await studentRepo.create(STUDENT);
  const cid = await addCycle(db, id, 0, '2026-11-25', '2026-12-24', 1500);
  await PaymentService.record({ cycleId: cid, amount: 500, date: '2026-12-01', method: 'CASH' });
  await expect(studentRepo.deletePermanently(id)).rejects.toThrow(/Archive/);
  await studentRepo.archive(id);
  expect((await studentRepo.list()).length).toBe(0);
  expect((await studentRepo.list({ filter: 'ARCHIVED' })).length).toBe(1);
  expect(await db.query('SELECT COUNT(*) AS n FROM payments')).toEqual([{ n: 1 }]);
  const fresh = await studentRepo.create({ ...STUDENT, name: 'Typo' });
  await studentRepo.deletePermanently(fresh);
  expect(await studentRepo.get(fresh)).toBeNull();
});

test('joining date is locked once payments exist; editable before (cycles regenerated)', async () => {
  const id = await studentRepo.create(STUDENT);
  await addCycle(db, id, 0, '2026-11-25', '2026-12-24', 1500);
  await studentRepo.update(id, { ...STUDENT, joining_date: '2026-11-20' });
  expect(await db.query('SELECT COUNT(*) AS n FROM billing_cycles')).toEqual([{ n: 0 }]);
  expect((await studentRepo.get(id))?.billing_resume_from).toBe('2026-11-20');
  const cid = await addCycle(db, id, 0, '2026-11-20', '2026-12-19', 1500);
  await PaymentService.record({ cycleId: cid, amount: 100, date: '2026-12-01', method: 'CASH' });
  await expect(studentRepo.update(id, { ...STUDENT, joining_date: '2026-11-01' })).rejects.toThrow(/cannot be changed/);
});

test('validation', () => {
  expect(isValidMobile('9876543210')).toBe(true);
  expect(isValidMobile('+91 98765 43210')).toBe(true);
  expect(isValidMobile('12345')).toBe(false);
  expect(isValidMobile('5876543210')).toBe(false);
  expect(validateStudent({ ...STUDENT, name: ' ' }).name).toBeTruthy();
  expect(validateStudent({ ...STUDENT, parent_phone: '', student_phone: '' }).parent_phone).toBeTruthy();
  expect(validateStudent({ ...STUDENT, monthly_fee: 0 }).monthly_fee).toBeTruthy();
  expect(validateStudent({ ...STUDENT, joining_date: '2026-02-30' }).joining_date).toBeTruthy();
  expect(validateStudent(STUDENT)).toEqual({});
});
