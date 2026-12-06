import { groupIN } from '../utils/format';
import { fmtDate } from '../utils/date';

export const REMINDER_PLACEHOLDERS = ['student_name', 'parent_name', 'amount', 'balance', 'total_due', 'due_date', 'billing_period', 'center_name', 'teacher_name'];
export const CONFIRMATION_PLACEHOLDERS = [
  'student_name', 'parent_name', 'paid_amount', 'total_fee', 'remaining_balance', 'total_outstanding', 'status_line',
  'payment_date', 'payment_method', 'billing_period', 'months', 'center_name', 'teacher_name',
];
export const WELCOME_PLACEHOLDERS = ['student_name', 'parent_name', 'monthly_fee', 'joining_date', 'center_name', 'teacher_name'];

/** Same semantics as Templates.render in SmsEngine.kt: unknown placeholders are left untouched. */
export function renderTemplate(t: string, values: Record<string, string>): string {
  return t.replace(/\{([a-z_]+)\}/g, (m, k) => (k in values ? values[k] : m));
}

export function reminderValues(p: {
  student: string; parent: string; fee: number; previous: number; thisOutstanding: number; due: string; start: string; end: string; teacher: string; center?: string;
}) {
  return {
    student_name: p.student,
    parent_name: p.parent || 'Parent',
    amount: groupIN(p.fee),
    balance: groupIN(p.previous),
    total_due: groupIN(p.previous + p.thisOutstanding),
    due_date: fmtDate(p.due),
    billing_period: `${fmtDate(p.start)} - ${fmtDate(p.end)}`,
    center_name: p.center || p.teacher,
    teacher_name: p.teacher,
  };
}

export function confirmationValues(p: {
  student: string; parent: string; paid: number; fee: number; remaining: number; totalOutstanding: number;
  date: string; method: string; start: string; end: string; teacher: string; center?: string;
  /** Advance payments: number of months covered and a custom status line. */
  months?: number; statusLine?: string;
}) {
  return {
    student_name: p.student,
    parent_name: p.parent || 'Parent',
    paid_amount: groupIN(p.paid),
    total_fee: groupIN(p.fee),
    remaining_balance: groupIN(p.remaining),
    total_outstanding: groupIN(p.totalOutstanding),
    status_line: p.statusLine ?? (p.remaining === 0 ? 'This billing cycle is now fully paid.' : `Remaining balance for this cycle: ₹${groupIN(p.remaining)}.`),
    payment_date: fmtDate(p.date),
    payment_method: p.method,
    billing_period: `${fmtDate(p.start)} - ${fmtDate(p.end)}`,
    months: String(p.months ?? 1),
    center_name: p.center || p.teacher,
    teacher_name: p.teacher,
  };
}

export function welcomeValues(p: { student: string; parent: string; fee: number; joining: string; center: string; teacher: string }) {
  return {
    student_name: p.student,
    parent_name: p.parent || 'Parent',
    monthly_fee: groupIN(p.fee),
    joining_date: fmtDate(p.joining),
    center_name: p.center || p.teacher,
    teacher_name: p.teacher,
  };
}

export const SMS_TYPE_LABEL: Record<string, string> = {
  REMINDER: 'Monthly reminder',
  PAYMENT: 'Payment confirmation',
  WELCOME: 'Welcome message',
};
