import { setDb } from '../src/database/db';
import { migrate } from '../src/database/migrations';
import { settingsRepo } from '../src/database/repositories/settingsRepo';
import { studentRepo } from '../src/database/repositories/studentRepo';
import { BillingService } from '../src/services/BillingService';
import { PaymentError, PaymentService, setAfterPaymentHook } from '../src/services/PaymentService';
import { addCycle, createTestDb, STUDENT } from './helpers/sqliteDb';

jest.mock('../src/native', () => ({ NativeSms: { runEngine: jest.fn(() => Promise.resolve(0)) } }));

let db: ReturnType<typeof createTestDb>;
let sid: number;
let cid: number;
const hook = jest.fn();

beforeEach(async () => {
  db = createTestDb();
  setDb(db);
  await migrate();
  setAfterPaymentHook(hook);
  hook.mockClear();
  sid = await studentRepo.create(STUDENT);
  cid = await addCycle(db, sid, 0, '2026-11-25', '2026-12-24', 1500);
});

const cycle = async () => (await db.query('SELECT * FROM billing_cycles WHERE id=?', [cid]))[0];
const pay = (amount: number) => PaymentService.record({ cycleId: cid, amount, date: '2026-12-03', method: 'UPI' });

test('full payment marks cycle PAID', async () => {
  const r = await pay(1500);
  expect(r.remaining).toBe(0);
  expect(await cycle()).toMatchObject({ amount_paid: 1500, status: 'PAID' });
});

test('partial then remaining: ₹500 + ₹1000 → PAID with two transactions', async () => {
  expect((await pay(500)).remaining).toBe(1000);
  expect(await cycle()).toMatchObject({ amount_paid: 500, status: 'PARTIAL' });
  expect((await pay(1000)).remaining).toBe(0);
  expect(await cycle()).toMatchObject({ amount_paid: 1500, status: 'PAID' });
  const rows = await db.query('SELECT amount FROM payments ORDER BY id');
  expect(rows.map((r: any) => r.amount)).toEqual([500, 1000]);
});

test('multiple small payments accumulate', async () => {
  for (const a of [100, 200, 300]) await pay(a);
  expect(await cycle()).toMatchObject({ amount_paid: 600, status: 'PARTIAL' });
  expect(await db.query('SELECT COUNT(*) AS n FROM payments')).toEqual([{ n: 3 }]);
});

test('overpayment and invalid amounts are rejected; nothing is written', async () => {
  await pay(1000);
  await expect(pay(600)).rejects.toBeInstanceOf(PaymentError);
  await expect(PaymentService.record({ cycleId: cid, amount: 0, date: '2026-12-03', method: 'CASH' })).rejects.toThrow(/greater than zero/);
  await expect(PaymentService.record({ cycleId: cid, amount: 10.5, date: '2026-12-03', method: 'CASH' })).rejects.toThrow();
  await expect(PaymentService.record({ cycleId: cid, amount: 10, date: '2026-02-30', method: 'CASH' })).rejects.toThrow(/date/);
  expect(await cycle()).toMatchObject({ amount_paid: 1000 });
  expect(await db.query('SELECT COUNT(*) AS n FROM payments')).toEqual([{ n: 1 }]);
});

test('paid cycle rejects further payments', async () => {
  await pay(1500);
  await expect(pay(1)).rejects.toThrow(/already fully paid/);
});

test('outstanding balance across started cycles (months not started yet are not due)', async () => {
  await addCycle(db, sid, 1, '2026-10-25', '2026-11-24', 1500);
  await addCycle(db, sid, 2, '2099-01-25', '2099-02-24', 1500);
  await pay(500);
  expect(await BillingService.outstanding(sid)).toBe(2500);
});

test('edit recalculates balance and never queues another SMS', async () => {
  await settingsRepo.set({ confirmations_enabled: '1' });
  const r = await pay(500);
  hook.mockClear();
  await PaymentService.edit(r.paymentId, { amount: 700, date: '2026-12-04', method: 'CASH', notes: 'fix' });
  expect(await cycle()).toMatchObject({ amount_paid: 700, status: 'PARTIAL' });
  expect(hook).not.toHaveBeenCalled();
  expect(await db.query("SELECT COUNT(*) AS n FROM sms_events WHERE type='PAYMENT'")).toEqual([{ n: 1 }]);
  await expect(PaymentService.edit(r.paymentId, { amount: 1501, date: '2026-12-04', method: 'CASH' })).rejects.toBeInstanceOf(PaymentError);
  expect(await cycle()).toMatchObject({ amount_paid: 700 });
});

test('void keeps the record, removes it from the balance and cancels pending SMS', async () => {
  await settingsRepo.set({ confirmations_enabled: '1' });
  const r = await pay(1500);
  await PaymentService.void(r.paymentId, 'entered twice');
  expect(await cycle()).toMatchObject({ amount_paid: 0, status: 'UNPAID' });
  expect((await PaymentService.get(r.paymentId))?.voided_at).toBeTruthy();
  expect((await db.query('SELECT status FROM sms_events'))[0]).toEqual({ status: 'CANCELLED' });
  await expect(PaymentService.void(r.paymentId, 'again')).rejects.toThrow();
});

test('payment confirmation SMS is queued once per payment with the correct text', async () => {
  await settingsRepo.set({ confirmations_enabled: '1', teacher_name: 'Arindam' });
  const r1 = await pay(500);
  expect(r1.smsQueued).toBe(true);
  expect(hook).toHaveBeenCalledTimes(1);
  await pay(1000);
  const ev = await db.query('SELECT event_key, message, status, payment_id FROM sms_events ORDER BY id');
  expect(ev).toHaveLength(2);
  expect(new Set(ev.map((e: any) => e.event_key)).size).toBe(2);
  expect(ev[0].payment_id).toBe(r1.paymentId);
  expect(ev[0].message).toContain('₹500');
  expect(ev[0].message).toContain('Remaining balance for this cycle: ₹1,000');
  expect(ev[0].message).toContain('- Arindam');
  expect(ev[1].message).toContain('fully paid');
  expect(ev.every((e: any) => e.status === 'PENDING')).toBe(true);
});

test('duplicate confirmation impossible: an event with the same payment key is ignored', async () => {
  await settingsRepo.set({ confirmations_enabled: '1' });
  await pay(500);
  const key = (await db.query('SELECT event_key FROM sms_events'))[0].event_key;
  await db.execute("INSERT OR IGNORE INTO sms_events(event_key,type,student_id,status,scheduled_at,created_at,updated_at) VALUES(?,'PAYMENT',?,'PENDING',0,0,0)", [key, sid]);
  expect(await db.query('SELECT COUNT(*) AS n FROM sms_events')).toEqual([{ n: 1 }]);
});

test('no SMS when confirmations are disabled globally or for the student', async () => {
  expect((await pay(100)).smsQueued).toBe(false);
  await settingsRepo.set({ confirmations_enabled: '1' });
  await studentRepo.setSmsFlags(sid, true, false);
  expect((await pay(100)).smsQueued).toBe(false);
  expect(await db.query('SELECT COUNT(*) AS n FROM sms_events')).toEqual([{ n: 0 }]);
});

test('DB constraint also blocks amount_paid > fee', async () => {
  await expect(db.execute('UPDATE billing_cycles SET amount_paid=2000 WHERE id=?', [cid])).rejects.toThrow();
});

describe('advance payments', () => {
  const adv = (amount: number, startCycleId: number | undefined = cid) =>
    PaymentService.recordAdvance({ studentId: sid, startCycleId, amount, date: '2026-12-03', method: 'CASH' });
  const cycles = () => db.query('SELECT cycle_index, start_date, end_date, fee, amount_paid, status FROM billing_cycles ORDER BY cycle_index');

  test('5 × fee covers 5 months: creates future cycles, one SMS for the whole period', async () => {
    await settingsRepo.set({ confirmations_enabled: '1', teacher_name: 'Arindam' });
    const plan = await PaymentService.planAdvance(sid, cid, 7500);
    expect(plan).toMatchObject({ fullMonths: 5, remainder: 0, start: '2026-11-25', end: '2027-04-24' });
    const r = await adv(7500);
    expect((await cycles()).map((c: any) => [c.start_date, c.end_date, c.status])).toEqual([
      ['2026-11-25', '2026-12-24', 'PAID'], ['2026-12-25', '2027-01-24', 'PAID'], ['2027-01-25', '2027-02-24', 'PAID'],
      ['2027-02-25', '2027-03-24', 'PAID'], ['2027-03-25', '2027-04-24', 'PAID'],
    ]);
    const pays = await db.query('SELECT amount, group_uid FROM payments ORDER BY id');
    expect(pays.map((p: any) => p.amount)).toEqual([1500, 1500, 1500, 1500, 1500]);
    expect(new Set(pays.map((p: any) => p.group_uid)).size).toBe(1);
    const sms = await db.query("SELECT message FROM sms_events WHERE type='PAYMENT'");
    expect(sms).toHaveLength(1);
    expect(sms[0].message).toContain('₹7,500');
    expect(sms[0].message).toContain('25 Nov 2026 - 24 Apr 2027');
    expect(sms[0].message).toContain('Fees are paid up to 24 Apr 2027.');
    expect(hook).toHaveBeenCalledTimes(1);
    const d = await PaymentService.details(r.paymentId);
    expect(d).toMatchObject({ group_total: 7500, group_months: 5, group_start: '2026-11-25', group_end: '2027-04-24', group_last_balance: 0 });
  });

  test('part-month amount: full months paid, remainder lowers the next month', async () => {
    await settingsRepo.set({ confirmations_enabled: '1' });
    await adv(3450);
    expect((await cycles()).map((c: any) => [c.amount_paid, c.status])).toEqual([[1500, 'PAID'], [1500, 'PAID'], [450, 'PARTIAL']]);
    const msg = (await db.query("SELECT message FROM sms_events WHERE type='PAYMENT'"))[0].message;
    expect(msg).toContain('Fees are paid up to 24 Jan 2027. Balance of ₹1,050 remains for 25 Jan 2027 - 24 Feb 2027.');
    // The partly paid month can be completed later with a normal payment.
    const third = (await db.query('SELECT id FROM billing_cycles WHERE cycle_index=2'))[0].id;
    expect((await PaymentService.record({ cycleId: third, amount: 1050, date: '2026-12-04', method: 'UPI' })).remaining).toBe(0);
  });

  test('months ↔ amount: starts from what is still due in the chosen cycle', async () => {
    await pay(500);
    expect(await PaymentService.amountForMonths(sid, cid, 3)).toBe(1000 + 1500 + 1500);
    expect((await PaymentService.planAdvance(sid, cid, 4000)).fullMonths).toBe(3);
  });

  test('when nothing is due, the advance starts with the next month', async () => {
    await pay(1500);
    await adv(3000, undefined);
    expect((await cycles()).map((c: any) => c.status)).toEqual(['PAID', 'PAID', 'PAID']);
  });

  test('void cancels every month of the advance; correction is refused', async () => {
    const r = await adv(4500);
    await expect(PaymentService.edit(r.paymentId, { amount: 100, date: '2026-12-03', method: 'CASH' })).rejects.toThrow(/several months/);
    await PaymentService.void(r.paymentId, 'wrong');
    expect((await cycles()).map((c: any) => c.amount_paid)).toEqual([0, 0, 0]);
    expect(await db.query('SELECT COUNT(*) AS n FROM payments WHERE voided_at IS NULL')).toEqual([{ n: 0 }]);
  });

  test('paused students and huge amounts are rejected without writes', async () => {
    await expect(adv(1500 * 62)).rejects.toThrow(/at most/);
    await studentRepo.pause(sid);
    await expect(adv(3000)).rejects.toThrow(/Resume/);
    expect(await db.query('SELECT COUNT(*) AS n FROM payments')).toEqual([{ n: 0 }]);
  });

  test('migration v3 adds group_uid', async () => {
    expect(await db.query('SELECT MAX(version) AS v FROM schema_migrations')).toEqual([{ v: 3 }]);
  });
});

describe('automatic allocation (oldest due month first)', () => {
  let s2: number;
  beforeEach(async () => {
    // ₹100/month, joined 1 Oct 2026, never paid: Oct, Nov, Dec unpaid.
    s2 = await studentRepo.create({ ...STUDENT, name: 'Riya', joining_date: '2026-10-01', monthly_fee: 100 });
    await addCycle(db, s2, 0, '2026-10-01', '2026-10-31', 100);
    await addCycle(db, s2, 1, '2026-11-01', '2026-11-30', 100);
    await addCycle(db, s2, 2, '2026-12-01', '2026-12-31', 100);
  });
  const payAuto = (amount: number) => PaymentService.recordAdvance({ studentId: s2, amount, date: '2026-12-06', method: 'CASH' });
  const rows = async () =>
    (await db.query('SELECT start_date, amount_paid, status FROM billing_cycles WHERE student_id=? ORDER BY cycle_index', [s2])).map(
      (c: any) => [c.start_date, c.amount_paid, c.status],
    );

  test('₹300 clears all three months, paid up to 31 Dec', async () => {
    const r = await payAuto(300);
    expect(r.plan).toMatchObject({ fullMonths: 3, remainder: 0, start: '2026-10-01', end: '2026-12-31', paidUpTo: '2026-12-31' });
    expect(await rows()).toEqual([['2026-10-01', 100, 'PAID'], ['2026-11-01', 100, 'PAID'], ['2026-12-01', 100, 'PAID']]);
  });

  test('₹450 clears dues, pays January and puts ₹50 towards February; one SMS', async () => {
    await settingsRepo.set({ confirmations_enabled: '1', teacher_name: 'Pritam' });
    const r = await payAuto(450);
    expect(r.plan).toMatchObject({ fullMonths: 4, remainder: 50, paidUpTo: '2027-01-31', end: '2027-02-28' });
    expect(await rows()).toEqual([
      ['2026-10-01', 100, 'PAID'], ['2026-11-01', 100, 'PAID'], ['2026-12-01', 100, 'PAID'],
      ['2027-01-01', 100, 'PAID'], ['2027-02-01', 50, 'PARTIAL'],
    ]);
    const sms = await db.query("SELECT message FROM sms_events WHERE type='PAYMENT' AND student_id=?", [s2]);
    expect(sms).toHaveLength(1);
    expect(sms[0].message).toContain('₹450');
    expect(sms[0].message).toContain('01 Oct 2026 - 28 Feb 2027');
    expect(sms[0].message).toContain('Fees are paid up to 31 Jan 2027. Balance of ₹50 remains for 01 Feb 2027 - 28 Feb 2027.');
  });

  test('payment history shows one combined row per payment as entered', async () => {
    const r = await payAuto(450);
    await payAuto(20);
    const hist = await PaymentService.forStudent(s2);
    expect(hist.map((h: any) => [h.id, h.amount, h.start_date, h.end_date, h.group_size])).toEqual([
      [hist[0].id, 20, '2027-02-01', '2027-02-28', 1],
      [r.paymentId, 450, '2026-10-01', '2027-02-28', 5],
    ]);
    const recent = (await PaymentService.recent(10)).filter((x: any) => x.student_id === s2);
    expect(recent.map((x: any) => x.amount)).toEqual([20, 450]);
  });

  test('a small amount goes to the oldest month; the next payment continues from there', async () => {
    await payAuto(60);
    await payAuto(100);
    expect(await rows()).toEqual([['2026-10-01', 100, 'PAID'], ['2026-11-01', 60, 'PARTIAL'], ['2026-12-01', 0, 'UNPAID']]);
    expect(await PaymentService.amountForMonths(s2, undefined, 2)).toBe(40 + 100);
  });

  test('a payment inside one month can still be corrected', async () => {
    const r = await payAuto(60);
    await PaymentService.edit(r.paymentId, { amount: 80, date: '2026-12-06', method: 'UPI' });
    expect((await rows())[0]).toEqual(['2026-10-01', 80, 'PARTIAL']);
    const multi = await payAuto(150);
    await expect(PaymentService.edit(multi.paymentId, { amount: 10, date: '2026-12-06', method: 'UPI' })).rejects.toThrow(/several months/);
  });
});
