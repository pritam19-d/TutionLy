import { addDays, cycleEnd, cycleStart, nextBillingDate } from '../src/utils/date';
import { BillingService } from '../src/services/BillingService';

jest.mock('../src/native', () => ({ NativeSms: { syncBilling: jest.fn() } }));

// Same vectors as android/app/src/test/java/com/tutionly/core/BillingMathTest.kt (the native generator).
describe('anniversary billing dates (TS mirror of BillingEngine.kt)', () => {
  test('25 Nov joining → 25 Nov–24 Dec, 25 Dec–24 Jan, 25 Jan–24 Feb', () => {
    expect([cycleStart('2026-11-25', 0), cycleEnd('2026-11-25', 0)]).toEqual(['2026-11-25', '2026-12-24']);
    expect([cycleStart('2026-11-25', 1), cycleEnd('2026-11-25', 1)]).toEqual(['2026-12-25', '2027-01-24']);
    expect([cycleStart('2026-11-25', 2), cycleEnd('2026-11-25', 2)]).toEqual(['2027-01-25', '2027-02-24']);
  });
  test('31 Jan clamps to month end without drifting', () => {
    expect(cycleStart('2027-01-31', 1)).toBe('2027-02-28');
    expect(cycleStart('2027-01-31', 2)).toBe('2027-03-31');
    expect(cycleStart('2027-01-31', 3)).toBe('2027-04-30');
    expect(cycleEnd('2027-01-31', 0)).toBe('2027-02-27');
    expect(cycleEnd('2027-01-31', 1)).toBe('2027-03-30');
  });
  test('leap years', () => {
    expect(cycleStart('2028-01-31', 1)).toBe('2028-02-29');
    expect(cycleStart('2028-02-29', 12)).toBe('2029-02-28');
    expect(cycleStart('2028-02-29', 48)).toBe('2032-02-29');
    expect(cycleStart('2028-02-29', 1)).toBe('2028-03-29');
  });
  test('29th/30th joiners', () => {
    expect(cycleStart('2027-01-29', 1)).toBe('2027-02-28');
    expect(cycleStart('2027-01-30', 1)).toBe('2027-02-28');
    expect(cycleStart('2027-01-30', 2)).toBe('2027-03-30');
  });
  test('year rollover', () => {
    expect(cycleStart('2026-12-15', 1)).toBe('2027-01-15');
    expect(cycleStart('2026-12-15', 13)).toBe('2028-01-15');
  });
  test('cycles are contiguous (end + 1 day = next start)', () => {
    for (const j of ['2027-01-31', '2028-02-29', '2026-11-25', '2026-08-30']) {
      for (let i = 0; i < 30; i++) expect(addDays(cycleEnd(j, i), 1)).toBe(cycleStart(j, i + 1));
    }
  });
  test('next billing date respects resume date (paused months skipped)', () => {
    expect(nextBillingDate('2026-11-25', '2026-11-25', '2026-12-03')).toBe('2026-12-25');
    // Paused, resumed on 3 Feb 2027 → next charge 25 Feb 2027
    expect(nextBillingDate('2026-11-25', '2027-02-03', '2027-02-03')).toBe('2027-02-25');
  });
  test('overdue display status', () => {
    expect(BillingService.displayStatus({ status: 'UNPAID', due_date: '2026-12-01' }, '2026-12-03')).toBe('OVERDUE');
    expect(BillingService.displayStatus({ status: 'PARTIAL', due_date: '2026-12-25' }, '2026-12-03')).toBe('PARTIAL');
    expect(BillingService.displayStatus({ status: 'PAID', due_date: '2026-01-01' }, '2026-12-03')).toBe('PAID');
  });
});
