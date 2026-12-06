import { StudentInput } from '../types';
import { isValidISO } from './date';

/** Indian mobile: optional +91/0 prefix, then 10 digits starting 6-9. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  return digits;
}
export function isValidMobile(raw: string): boolean {
  const d = raw.replace(/[\s-]/g, '');
  return /^(\+91|91|0)?[6-9]\d{9}$/.test(d);
}

export function validateStudent(s: StudentInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!s.name.trim()) e.name = 'Student name is required';
  else if (s.name.trim().length > 80) e.name = 'Name is too long';
  if (s.parent_name.length > 80) e.parent_name = 'Name is too long';
  if (!s.student_phone.trim() && !s.parent_phone.trim()) e.parent_phone = 'Enter at least one mobile number';
  if (s.student_phone.trim() && !isValidMobile(s.student_phone)) e.student_phone = 'Enter a valid 10-digit mobile number';
  if (s.parent_phone.trim() && !isValidMobile(s.parent_phone)) e.parent_phone = 'Enter a valid 10-digit mobile number';
  if (!isValidISO(s.joining_date)) e.joining_date = 'Pick a valid joining date';
  if (!Number.isInteger(s.monthly_fee) || s.monthly_fee <= 0) e.monthly_fee = 'Enter the monthly fee in whole rupees';
  else if (s.monthly_fee > 10000000) e.monthly_fee = 'Fee looks too large';
  return e;
}

export function parseAmount(text: string): number | null {
  const t = text.replace(/[,\s₹]/g, '');
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

/** Contact numbers come as "+91 98765-43210", "098765 43210" etc. Returns the 10-digit Indian mobile when possible. */
export function phoneFromContact(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}
