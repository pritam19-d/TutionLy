import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { LicenceStatus, NativeLicense } from '../native';
import { fmtDate } from '../utils/date';

export { NativeLicense };
export type { LicenceStatus };

export const LICENCE_TITLE: Record<Exclude<LicenceStatus['state'], 'OK'>, { title: string; body: (s: LicenceStatus) => string }> = {
  EXPIRED: {
    title: 'This app has expired',
    body: s => `Tution.ly was valid until ${fmtDate(s.expiry)}. Contact the developer to renew it. Your data is safe on this phone and will be available again after renewal.`,
  },
  INSTALL_LATE: {
    title: 'This copy can no longer be activated',
    body: s => `This version had to be installed by ${fmtDate(s.installBefore)}. Contact the developer for an up-to-date copy.`,
  },
  CLOCK_BACK: {
    title: 'Phone date looks wrong',
    body: () => 'The date on this phone is earlier than when Tution.ly was last used. Set the correct date and time (Settings → System → Date & time), then reopen the app.',
  },
};

/** Prefilled renewal request; the teacher can still edit it in the mail / WhatsApp / SMS app. */
export function renewalMessage(s: LicenceStatus, teacher: string, centre: string): string {
  const state = s.state === 'OK' ? `is valid till ${fmtDate(s.expiry)}` : `has expired (valid till ${fmtDate(s.expiry)})`;
  const who = [teacher && `Teacher: ${teacher}`, centre && `Centre: ${centre}`].filter(Boolean).join(', ');
  return `Hi Pritam, my Tution.ly app ${state}. Please renew it.${who ? ` ${who}.` : ''}`;
}

const enc = encodeURIComponent;

export const Contact = {
  mail: (s: LicenceStatus, msg: string) => Linking.openURL(`mailto:${s.mailTo}?subject=${enc('Tution.ly renewal request')}&body=${enc(msg)}`),
  whatsapp: (s: LicenceStatus, msg: string) => Linking.openURL(`https://wa.me/${s.mobile}?text=${enc(msg)}`),
  sms: (s: LicenceStatus, msg: string) => Linking.openURL(`sms:+${s.mobile}?body=${enc(msg)}`),
};

export function useLicenceStatus(): LicenceStatus | null {
  const [s, setS] = useState<LicenceStatus | null>(null);
  useEffect(() => {
    NativeLicense.status().then(setS).catch(() => {});
  }, []);
  return s;
}
