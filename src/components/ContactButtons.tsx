import React from 'react';
import { Alert, View } from 'react-native';
import { Contact, LicenceStatus, renewalMessage } from '../services/LicenseService';
import { Button } from './ui';

/** "Contact Via Mail / WhatsApp / SMS" with a prefilled renewal request. Only buttons configured in .env are shown. */
export default function ContactButtons({ status, teacher, centre }: { status: LicenceStatus; teacher: string; centre: string }) {
  const msg = renewalMessage(status, teacher, centre);
  const open = (fn: (s: LicenceStatus, m: string) => Promise<unknown>, what: string) => () =>
    fn(status, msg).catch(() => Alert.alert(`Could not open ${what}`, `No ${what} app was found on this phone.`));
  return (
    <View style={{ gap: 10, marginTop: 14 }}>
      {status.mailTo ? <Button title="✉️  Contact Via Mail" onPress={open(Contact.mail, 'mail')} full /> : null}
      {status.mobile ? <Button title="💬  Contact Via WhatsApp" variant="secondary" onPress={open(Contact.whatsapp, 'WhatsApp')} full /> : null}
      {status.mobile ? <Button title="📱  Contact Via SMS" variant="secondary" onPress={open(Contact.sms, 'SMS')} full /> : null}
    </View>
  );
}
