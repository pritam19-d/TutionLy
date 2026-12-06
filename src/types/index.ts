export type StudentStatus = 'ACTIVE' | 'PAUSED';
export type RecipientPref = 'DEFAULT' | 'PARENT' | 'STUDENT';
export type CycleStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type DisplayCycleStatus = CycleStatus | 'OVERDUE';
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK' | 'OTHER';
export type SmsType = 'REMINDER' | 'PAYMENT' | 'WELCOME';
export type SmsStatus = 'PENDING' | 'SENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'CANCELLED';

/** Non-financial student data: safe to render without the financial lock. */
export interface Student {
  id: number;
  name: string;
  parent_name: string;
  student_phone: string;
  parent_phone: string;
  joining_date: string;
  address: string;
  notes: string;
  status: StudentStatus;
  billing_resume_from: string;
  paused_at: string | null;
  sms_reminders: number;
  sms_confirmations: number;
  recipient_pref: RecipientPref;
  archived_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface StudentInput {
  name: string;
  parent_name: string;
  student_phone: string;
  parent_phone: string;
  joining_date: string;
  monthly_fee: number;
  address: string;
  notes: string;
  sms_reminders: boolean;
  sms_confirmations: boolean;
  recipient_pref: RecipientPref;
}

export interface BillingCycle {
  id: number;
  student_id: number;
  cycle_index: number;
  start_date: string;
  end_date: string;
  due_date: string;
  fee: number;
  amount_paid: number;
  status: CycleStatus;
  created_at: number;
}

export interface Payment {
  id: number;
  uid: string;
  student_id: number;
  cycle_id: number;
  amount: number;
  payment_date: string;
  method: PaymentMethod;
  notes: string;
  voided_at: number | null;
  void_reason: string | null;
  /** Shared by the rows of one advance (multi-month) payment; null for a normal payment. */
  group_uid: string | null;
  created_at: number;
  updated_at: number;
}

export interface SmsEvent {
  id: number;
  event_key: string;
  type: SmsType;
  student_id: number;
  cycle_id: number | null;
  payment_id: number | null;
  recipient: string | null;
  message: string | null;
  sim_used: string | null;
  status: SmsStatus;
  failure_reason: string | null;
  attempts: number;
  scheduled_at: number;
  sent_at: number | null;
  delivered_at: number | null;
  created_at: number;
  student_name?: string;
}
