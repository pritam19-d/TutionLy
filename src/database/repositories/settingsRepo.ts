import { db } from '../db';

export const REMINDER_TEMPLATE =
  'Dear {parent_name}, {student_name} has completed another month of tuition. Monthly fee: ₹{amount}. Previous outstanding balance: ₹{balance}. Kindly make the payment. Thank you. - {teacher_name}';
export const CONFIRMATION_TEMPLATE =
  "Dear {parent_name}, we have received ₹{paid_amount} for {student_name}'s tuition fees ({billing_period}). {status_line} Thank you. - {teacher_name}";

export const WELCOME_TEMPLATE =
  'Dear {parent_name}, welcome! {student_name} has been enrolled for tuition from {joining_date}. Monthly fee: ₹{monthly_fee}. For any queries, feel free to contact me. Thank you. - {teacher_name}';

export const DEFAULT_SETTINGS = {
  teacher_name: 'Teacher',
  center_name: '',
  theme: 'system' as 'system' | 'dark' | 'light',
  currency_symbol: '₹',
  app_lock_enabled: '1',
  /** seconds in background before re-lock; 0 = every time the app is reopened */
  app_lock_timeout: '0',
  /** 'leave' = re-authenticate whenever the financial section is re-entered; otherwise seconds */
  fin_lock_timeout: 'leave',
  secure_screens: '1',
  reminders_enabled: '0',
  reminders_enabled_at: '',
  reminder_offset: '1',
  reminder_time: '09:00',
  reminder_recipient: 'PARENT',
  reminder_sim: 'DEFAULT',
  reminder_template: REMINDER_TEMPLATE,
  remind_paid: '0',
  confirmations_enabled: '0',
  confirmation_recipient: 'PARENT',
  confirmation_sim: 'DEFAULT',
  confirmation_template: CONFIRMATION_TEMPLATE,
  /** '1' = after adding a student, ask whether to send a welcome SMS to the parent */
  welcome_prompt: '1',
  welcome_template: WELCOME_TEMPLATE,
  /** 'NONE' = fail if the chosen SIM is missing; 'DEFAULT' = fall back to the default SIM */
  sim_fallback: 'NONE',
};
export type Settings = { [K in keyof typeof DEFAULT_SETTINGS]: string };
export type SettingKey = keyof Settings;

/** Keys that must never be imported from a backup (security posture stays as configured on this device). */
export const DEVICE_ONLY_KEYS: SettingKey[] = ['app_lock_enabled', 'app_lock_timeout', 'fin_lock_timeout', 'secure_screens'];

export const settingsRepo = {
  async all(): Promise<Settings> {
    const rows = await db().query<{ key: string; value: string }>('SELECT key, value FROM settings');
    const out: any = { ...DEFAULT_SETTINGS };
    for (const r of rows) if (r.key in out) out[r.key] = r.value;
    return out;
  },
  async set(values: Partial<Settings>): Promise<void> {
    const entries = Object.entries(values).filter(([k, v]) => k in DEFAULT_SETTINGS && v !== undefined);
    if (!entries.length) return;
    await db().transaction(
      entries.map(([k, v]) => ({
        sql: 'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        params: [k, String(v)],
      })),
    );
  },
};
