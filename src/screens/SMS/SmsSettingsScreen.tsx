import React, { useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { useApp } from '../../state/AppContext';
import { SMSService } from '../../services/SMSService';
import { CONFIRMATION_TEMPLATE, REMINDER_TEMPLATE, Settings, WELCOME_TEMPLATE } from '../../database/repositories/settingsRepo';
import { CONFIRMATION_PLACEHOLDERS, confirmationValues, REMINDER_PLACEHOLDERS, reminderValues, renderTemplate, WELCOME_PLACEHOLDERS, welcomeValues } from '../../services/templates';
import { NativeSystem, SimCard } from '../../native';
import { Button, Card, Field, InfoNote, Screen, SectionHeading, Segmented, SelectField, SwitchRow, TopBar } from '../../components/ui';
import { todayISO, addDays } from '../../utils/date';

const SAMPLE_R = (teacher: string, center: string) =>
  reminderValues({ student: 'Aarav Sharma', parent: 'Rajesh', fee: 1500, previous: 500, thisOutstanding: 1500, due: todayISO(), start: addDays(todayISO(), -30), end: addDays(todayISO(), -1), teacher, center });
const SAMPLE_C = (teacher: string, center: string) =>
  confirmationValues({ student: 'Aarav Sharma', parent: 'Rajesh', paid: 500, fee: 1500, remaining: 1000, totalOutstanding: 1000, date: todayISO(), method: 'UPI', start: addDays(todayISO(), -30), end: addDays(todayISO(), -1), teacher, center });
const SAMPLE_W = (teacher: string, center: string) =>
  welcomeValues({ student: 'Aarav Sharma', parent: 'Rajesh', fee: 1500, joining: todayISO(), center, teacher });

export default function SmsSettingsScreen({ navigation }: ScreenProps<'SmsSettings'>) {
  const { settings, reloadSettings, theme: t } = useApp();
  const [s, setS] = useState<Settings>(settings);
  const [sims, setSims] = useState<SimCard[]>([]);
  const [perm, setPerm] = useState<{ sendSms: boolean; phoneState: boolean } | null>(null);
  const [battery, setBattery] = useState(false);
  const [customOffset, setCustomOffset] = useState(['0', '1', '2', '3'].includes(settings.reminder_offset) ? '' : settings.reminder_offset);

  const refresh = async () => {
    setPerm(await SMSService.status());
    setSims(await SMSService.sims().catch(() => []));
    setBattery(await NativeSystem.batteryOptimized());
  };
  useEffect(() => { refresh(); }, []);

  const save = async (v: Partial<Settings>, msg = 'Saved') => {
    try {
      await SMSService.saveSettings(v);
      await reloadSettings();
      setS(p => ({ ...p, ...v }));
      ToastAndroid.show(msg, ToastAndroid.SHORT);
    } catch (e: any) {
      Alert.alert('Error', e?.message);
    }
  };
  const toggle = async (kind: 'REMINDER' | 'PAYMENT', on: boolean) => {
    try {
      await SMSService.setEnabled(kind, on);
      await reloadSettings();
      setS(p => ({ ...p, [kind === 'REMINDER' ? 'reminders_enabled' : 'confirmations_enabled']: on ? '1' : '0' }));
      refresh();
    } catch (e: any) {
      Alert.alert('SMS permission needed', e?.message, [{ text: 'OK' }, { text: 'Open settings', onPress: () => NativeSystem.openSettings('app') }]);
    }
  };

  const simOptions = [{ value: 'DEFAULT', label: 'Default' }, ...[0, 1].map(slot => {
    const sim = sims.find(x => x.slot === slot);
    return { value: `SLOT:${slot}`, label: sim ? `SIM ${slot + 1}${sim.carrier ? ` · ${sim.carrier}` : ''}` : `SIM ${slot + 1}` };
  })];

  return (
    <Screen>
      <TopBar title="SMS settings" onBack={navigation.goBack} />
      <Card>
        <Text style={{ color: t.text, fontWeight: '700' }}>Permissions & reliability</Text>
        <Text style={{ color: t.muted, fontSize: 11, marginTop: 6, lineHeight: 17 }}>
          Send SMS: {perm?.sendSms ? '✓ granted' : '✕ not granted'}{'\n'}
          SIM info (phone state): {perm?.phoneState ? `✓ granted · ${sims.length} active SIM${sims.length === 1 ? '' : 's'}` : '✕ not granted (only default SIM usable)'}{'\n'}
          Battery optimisation: {battery ? 'ON – reminders may be delayed' : 'OFF ✓'}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <Button small variant="secondary" title="Grant permissions" onPress={async () => { await SMSService.requestPermissions(); refresh(); }} />
          <Button small variant="secondary" title="Battery settings" onPress={() => NativeSystem.openSettings('battery')} />
          <Button small variant="secondary" title="App settings" onPress={() => NativeSystem.openSettings('app')} />
        </View>
      </Card>

      <SectionHeading title="A · Monthly fee reminders" />
      <Card>
        <SwitchRow label="Send automatic reminders" sub="After each billing cycle ends, using the phone's SIM." value={s.reminders_enabled === '1'} onChange={v => toggle('REMINDER', v)} />
        <Segmented label="Send after cycle ends" value={['0', '1', '2', '3'].includes(s.reminder_offset) ? s.reminder_offset : 'custom'}
          onChange={v => (v === 'custom' ? setCustomOffset(customOffset || '5') : save({ reminder_offset: v }))}
          options={[{ value: '0', label: 'Same day' }, { value: '1', label: '1 day' }, { value: '2', label: '2 days' }, { value: '3', label: '3 days' }, { value: 'custom', label: 'Custom' }]} />
        {(customOffset !== '' || !['0', '1', '2', '3'].includes(s.reminder_offset)) && (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field label="Custom days after cycle end (0–60)" value={customOffset} onChangeText={setCustomOffset} keyboardType="number-pad" />
            </View>
            <Button small title="Apply" onPress={() => {
              const n = Number(customOffset);
              if (!Number.isInteger(n) || n < 0 || n > 60) return Alert.alert('Invalid', 'Enter 0 to 60 days.');
              save({ reminder_offset: String(n) });
            }} />
          </View>
        )}
        <SelectField label="Sending time" value={s.reminder_time} onPress={async () => { const v = await NativeSystem.pickTime(s.reminder_time); if (v) save({ reminder_time: v }); }}
          hint="Cycle ending 24 Dec + 1 day offset → sent on 25 Dec at this time." />
        <Segmented label="Recipient" value={s.reminder_recipient} onChange={v => save({ reminder_recipient: v })}
          options={[{ value: 'PARENT', label: 'Parent (fallback student)' }, { value: 'STUDENT', label: 'Student (fallback parent)' }]} />
        <Segmented label="SIM" value={s.reminder_sim} onChange={v => save({ reminder_sim: v })} options={simOptions} />
        <SwitchRow label="Also remind when already paid" sub="Off: no reminder for fully paid cycles." value={s.remind_paid === '1'} onChange={v => save({ remind_paid: v ? '1' : '0' })} />
        <TemplateEditor value={s.reminder_template} placeholders={REMINDER_PLACEHOLDERS} sample={SAMPLE_R(s.teacher_name, s.center_name)} def={REMINDER_TEMPLATE}
          onSave={v => save({ reminder_template: v }, 'Reminder template saved')} />
      </Card>

      <SectionHeading title="B · Payment confirmations" />
      <Card>
        <SwitchRow label="Send automatic confirmations" sub="Sent once whenever you record a full or partial payment. Corrections never re-send." value={s.confirmations_enabled === '1'} onChange={v => toggle('PAYMENT', v)} />
        <Segmented label="Recipient" value={s.confirmation_recipient} onChange={v => save({ confirmation_recipient: v })}
          options={[{ value: 'PARENT', label: 'Parent (fallback student)' }, { value: 'STUDENT', label: 'Student (fallback parent)' }]} />
        <Segmented label="SIM" value={s.confirmation_sim} onChange={v => save({ confirmation_sim: v })} options={simOptions} />
        <TemplateEditor value={s.confirmation_template} placeholders={CONFIRMATION_PLACEHOLDERS} sample={SAMPLE_C(s.teacher_name, s.center_name)} def={CONFIRMATION_TEMPLATE}
          onSave={v => save({ confirmation_template: v }, 'Confirmation template saved')} />
      </Card>

      <SectionHeading title="C · Welcome message" />
      <Card>
        <SwitchRow label="Offer a welcome SMS after adding a student" sub="You confirm each one; it goes to the parent (student's number if no parent number), using the confirmation SIM."
          value={s.welcome_prompt === '1'} onChange={v => save({ welcome_prompt: v ? '1' : '0' })} />
        <TemplateEditor value={s.welcome_template} placeholders={WELCOME_PLACEHOLDERS} sample={SAMPLE_W(s.teacher_name, s.center_name)} def={WELCOME_TEMPLATE}
          onSave={v => save({ welcome_template: v }, 'Welcome template saved')} />
      </Card>

      <SectionHeading title="If the selected SIM is missing" />
      <Card>
        <Segmented value={s.sim_fallback} onChange={v => save({ sim_fallback: v })}
          options={[{ value: 'NONE', label: 'Fail (retry later)' }, { value: 'DEFAULT', label: 'Use default SIM' }]} />
        <InfoNote text="Tution.ly never switches SIMs on its own unless you choose 'Use default SIM'. Failed messages can be retried from the SMS centre." />
      </Card>
    </Screen>
  );
}

function TemplateEditor({ value, placeholders, sample, def, onSave }: { value: string; placeholders: string[]; sample: Record<string, string>; def: string; onSave: (v: string) => void }) {
  const { theme: t } = useApp();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const preview = renderTemplate(text, sample);
  const segments = Math.ceil(preview.length / (/[^\x00-\x7F]/.test(preview) ? 67 : 153)) || 1;
  return (
    <View>
      <Text style={{ color: t.label, fontSize: 11, marginTop: 13, marginBottom: 7 }}>Message template</Text>
      <TextInput value={text} onChangeText={setText} multiline accessibilityLabel="Message template"
        style={{ borderWidth: 1, borderColor: t.border, borderRadius: 10, color: t.text, backgroundColor: t.card, padding: 12, minHeight: 110, textAlignVertical: 'top', fontSize: 12.5 }} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {placeholders.map(p => (
          <Pressable key={p} onPress={() => setText(x => `${x}{${p}}`)} style={{ backgroundColor: t.chipBg, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4 }}>
            <Text style={{ color: t.chipText, fontSize: 10 }}>{`{${p}}`}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: t.text, fontSize: 12, fontWeight: '700', marginTop: 12 }}>Preview (sample data)</Text>
      <View style={{ backgroundColor: t.preview, padding: 13, borderRadius: 10, marginTop: 8 }}>
        <Text style={{ color: t.text, fontSize: 12, lineHeight: 20 }}>{preview}</Text>
      </View>
      <Text style={{ color: t.muted, fontSize: 10, marginTop: 5 }}>{preview.length} characters · about {segments} SMS part{segments > 1 ? 's' : ''} (the ₹ symbol makes it Unicode)</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        <Button small title="Save template" onPress={() => (text.trim() ? onSave(text.trim()) : Alert.alert('Template is empty'))} />
        <Button small variant="secondary" title="Reset to default" onPress={() => setText(def)} />
      </View>
      {text.includes('{') && /\{(?![a-z_]+\})/.test(text) ? <InfoNote tone="warning" text="Check your braces: placeholders look like {student_name}." /> : null}
    </View>
  );
}
