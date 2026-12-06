import React, { useEffect, useState } from 'react';
import { Alert, Linking, Text, ToastAndroid } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../../state/AppContext';
import { BrandHeader, Button, Card, Field, NavRow, PageTitle, Screen, SectionHeading, Segmented } from '../../components/ui';

const AUTHOR_URL = 'https://in.linkedin.com/in/pritam19-d';

export default function SettingsScreen() {
  const nav = useNavigation<any>();
  const { settings, saveSettings, theme } = useApp();
  const [teacher, setTeacher] = useState(settings.teacher_name);
  const [center, setCenter] = useState(settings.center_name);
  const [symbol, setSymbol] = useState(settings.currency_symbol);
  useEffect(() => {
    setTeacher(settings.teacher_name);
    setCenter(settings.center_name);
    setSymbol(settings.currency_symbol);
  }, [settings.teacher_name, settings.center_name, settings.currency_symbol]);

  const saveProfile = async () => {
    if (!teacher.trim()) return Alert.alert('Teacher name is required', 'It is used in greetings, SMS and receipts.');
    await saveSettings({ teacher_name: teacher.trim(), center_name: center.trim(), currency_symbol: symbol.trim() || '₹' });
    ToastAndroid.show('Settings saved', ToastAndroid.SHORT);
  };

  return (
    <Screen>
      <BrandHeader />
      <PageTitle eyebrow="CUSTOMIZE YOUR APP" title="Settings ⚙️" />
      <SectionHeading title="Profile" />
      <Card>
        <Field label="Teacher name (used in SMS & receipts)" value={teacher} onChangeText={setTeacher} placeholder="e.g. Arindam" autoCapitalize="words" />
        <Field label="Tuition centre name" value={center} onChangeText={setCenter} placeholder="Optional" />
        <Field label="Currency symbol" value={symbol} onChangeText={setSymbol} maxLength={3} hint="Amounts use Indian digit grouping (1,50,000)." />
        <Button title="Save profile" onPress={saveProfile} full />
      </Card>

      <SectionHeading title="Appearance" />
      <Card>
        <Segmented label="Theme" value={settings.theme} onChange={v => saveSettings({ theme: v })}
          options={[{ value: 'system', label: 'System' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} />
      </Card>

      <SectionHeading title="App" />
      <Card style={{ paddingVertical: 4 }}>
        <NavRow icon="🔐" label="Security & privacy" sub="App lock, financial privacy lock, timeouts" onPress={() => nav.navigate('Security')} />
        <NavRow icon="✉️️" label="SMS settings" sub={`Reminders ${settings.reminders_enabled === '1' ? 'on' : 'off'} · confirmations ${settings.confirmations_enabled === '1' ? 'on' : 'off'}`} onPress={() => nav.navigate('SmsSettings')} />
        <NavRow icon="⫶☰" label="SMS centre & history" onPress={() => nav.navigate('SmsCenter')} />
        <NavRow icon="📊" label="Reports & exports" sub="CSV (Excel) and PDF" onPress={() => nav.navigate('Reports')} />
        <NavRow icon="💾" label="Backup & restore" sub="Local JSON file" onPress={() => nav.navigate('Backup')} />
        <NavRow icon="ⓘ" label="About Tution.ly" onPress={() => nav.navigate('About')} />
      </Card>
      <Text style={{ color: theme.muted, fontSize: 11, textAlign: 'center', marginTop: 22, marginBottom: 8 }}>Tution.ly v1.0.0 · Developed by <Text accessibilityRole="link" style={{ color: theme.link, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(AUTHOR_URL)}>Pritam Das</Text></Text>
    </Screen>
  );
}
