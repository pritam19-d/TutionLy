import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SmsFilter } from '../services/SMSService';

/** Route params carry IDs only — never financial values. */
export type RootStackParamList = {
  Tabs: undefined;
  StudentDetails: { id: number };
  StudentForm: { id?: number } | undefined;
  PaymentForm: { studentId: number; cycleId?: number; paymentId?: number; fullAmount?: boolean };
  PaymentDetails: { id: number };
  Receipt: { paymentId: number };
  SmsCenter: undefined;
  SmsHistory: { filter?: SmsFilter } | undefined;
  SmsSettings: undefined;
  Reports: undefined;
  Backup: undefined;
  Security: undefined;
  About: undefined;
};
export type TabParamList = { Home: undefined; Students: undefined; Fees: undefined; Calendar: undefined; Settings: undefined };

export type ScreenProps<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;
