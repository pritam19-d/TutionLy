import React from 'react';
import { Linking, Text } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../state/AppContext';
import { Card, Screen, SectionHeading, TopBar } from '../../components/ui';
import ContactButtons from '../../components/ContactButtons';
import { useLicenceStatus } from '../../services/LicenseService';
import { useApp } from '../../state/AppContext';
import { fmtDate } from '../../utils/date';

const AUTHOR_URL = 'https://in.linkedin.com/in/pritam19-d';

const ITEMS: [string, string][] = [
  ['Offline by design', 'All students, payments and settings are stored only in this phone’s private SQLite database. The release app has no INTERNET permission, no accounts, no cloud, no analytics and no ads.'],
  ['SMS', 'Messages are sent with Android’s SmsManager from your own SIM. Standard operator SMS charges apply. “Sent” means Android accepted the message; “Delivered” is shown only when the network returns a delivery report.'],
  ['Background reminders', 'A persistent WorkManager job (every ~15 min) plus an inexact Android alarm check for due reminders, survive restarts and app updates. Android battery saving can delay delivery; allow unrestricted battery use for best timing.'],
  ['Billing policy', 'Each cycle starts on the joining day of the month. In shorter months the date is clamped to the month’s last day (31 Jan → 28/29 Feb → 31 Mar). Pausing stops new cycles; resuming continues at the next anniversary.'],
  ['Security', 'App lock and the separate financial privacy lock both use your phone’s own screen lock / biometrics through Android BiometricPrompt. Your credentials are never seen or stored by the app.'],
  ['Permissions', 'SEND_SMS (send reminders/confirmations), READ_PHONE_STATE (list SIM cards for dual-SIM), RECEIVE_BOOT_COMPLETED (reschedule after restart), POST_NOTIFICATIONS (failed-SMS alerts without personal data), USE_BIOMETRIC (authentication).'],
  ['Buy me a Coffee', 'If this application was really helpful to you, feel free to send some remuneration.\nMy UPI Id - pd.2000@yescred']
];

export default function AboutScreen({ navigation }: ScreenProps<'About'>) {
  const t = useTheme();
  const { settings } = useApp();
  const licence = useLicenceStatus();
  return (
    <Screen>
      <TopBar title="About" onBack={navigation.goBack} />
      <Card style={{ alignItems: 'center', paddingVertical: 20 }}>
        <Text style={{ color: t.text, fontSize: 26, fontWeight: '800' }}>tution<Text style={{ color: t.primary }}>.ly</Text></Text>
        <Text style={{ color: t.muted, fontSize: 11, marginTop: 4 }}>Version 1.0.0 · Private tuition fee manager</Text>
        <Text style={{ color: t.text, fontSize: 12, marginTop: 8, fontWeight: '700' }}>Developed by <Text accessibilityRole="link" style={{ color: t.link, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(AUTHOR_URL)}>Pritam Das</Text></Text>
      </Card>
      {licence ? (
        <>
          <SectionHeading title="Licence" />
          <Card>
            <Text style={{ color: licence.warn ? t.warning ?? t.text : t.text, fontWeight: '700' }}>
              Licensed until {fmtDate(licence.expiry)}{licence.warn ? ` · ${licence.daysLeft} day${licence.daysLeft === 1 ? '' : 's'} left` : ''}
            </Text>
            <Text style={{ color: t.muted, fontSize: 11.5, marginTop: 4 }}>To renew, contact the developer. Your data stays on this phone.</Text>
            <ContactButtons status={licence} teacher={settings.teacher_name} centre={settings.center_name} />
          </Card>
        </>
      ) : null}
      {ITEMS.map(([h, b]) => (
        <React.Fragment key={h}>
          <SectionHeading title={h} />
          <Text style={{ color: t.muted, fontSize: 12, lineHeight: 18 }}>{b}</Text>
        </React.Fragment>
      ))}
    </Screen>
  );
}
