import { NativeModules } from 'react-native';
import { runExternal } from '../services/lifecycle';

const { TLSms, TLAuth, TLSystem, TLPdf, TLLicense } = NativeModules;

export interface SimCard {
  slot: number;
  subId: number;
  label: string;
  carrier: string;
  number: string;
}

export const NativeSms = {
  status: (): Promise<{ telephony: boolean; sendSms: boolean; phoneState: boolean }> => TLSms.status(),
  getSims: (): Promise<SimCard[]> => TLSms.getSims(),
  syncBilling: (): Promise<number> => TLSms.syncBilling(),
  runEngine: (): Promise<number> => TLSms.runEngine(),
  ensureScheduled: (): Promise<boolean> => TLSms.ensureScheduled(),
};

export type AuthAvailability = 'OK' | 'NO_DEVICE_LOCK' | 'UNAVAILABLE';
export const NativeAuth = {
  availability: (): Promise<AuthAvailability> => TLAuth.availability(),
  /** Resolves true on success; rejects with code CANCELLED | LOCKOUT | NO_DEVICE_LOCK | BUSY | ERROR. */
  authenticate: (title: string, subtitle: string): Promise<boolean> => runExternal(() => TLAuth.authenticate(title, subtitle)),
};

export const NativeSystem = {
  setSecure: (on: boolean): Promise<boolean> => TLSystem.setSecure(on),
  pickDate: (initial?: string): Promise<string | null> => runExternal(() => TLSystem.pickDate(initial ?? null)),
  pickTime: (initial?: string): Promise<string | null> => runExternal(() => TLSystem.pickTime(initial ?? null)),
  saveDocument: (fileName: string, mime: string, content: string | null, sourcePath: string | null): Promise<string | null> =>
    runExternal(() => TLSystem.saveDocument(fileName, mime, content, sourcePath)),
  openDocument: (): Promise<{ name: string; content: string } | null> => runExternal(() => TLSystem.openDocument()),
  /** System contact picker; no contacts permission needed. */
  pickContact: (): Promise<{ name: string; number: string } | null> => runExternal(() => TLSystem.pickContact()),
  writeCacheFile: (name: string, content: string): Promise<string> => TLSystem.writeCacheFile(name, content),
  shareFile: (path: string, mime: string, title: string): Promise<boolean> => runExternal(() => TLSystem.shareFile(path, mime, title), 1500, true),
  batteryOptimized: (): Promise<boolean> => TLSystem.batteryOptimized(),
  openSettings: (which: 'app' | 'battery' | 'security' | 'date'): Promise<boolean> => runExternal(() => TLSystem.openSettings(which), 1500, true),
};

export const NativePdf = {
  create: (spec: object): Promise<string> => TLPdf.create(JSON.stringify(spec)),
  preview: (path: string): Promise<string[]> => TLPdf.preview(path),
  clearCache: (): Promise<boolean> => TLPdf.clearCache(),
};

export type LicenceState = 'OK' | 'INSTALL_LATE' | 'EXPIRED' | 'CLOCK_BACK';
export interface LicenceStatus {
  state: LicenceState;
  daysLeft: number;
  /** Usable but within the last 15 days. */
  warn: boolean;
  expiry: string;
  installBefore: string;
  mailTo: string;
  /** Digits with country code (e.g. 9198xxxxxxxx), empty when not set in .env. */
  mobile: string;
}
export const NativeLicense = {
  status: (): Promise<LicenceStatus> => TLLicense.status(),
};
