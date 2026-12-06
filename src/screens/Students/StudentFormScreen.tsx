import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Text, TextInput, ToastAndroid, View } from 'react-native';
import { ScreenProps } from '../../navigation/types';
import { studentRepo } from '../../database/repositories/studentRepo';
import { BillingService } from '../../services/BillingService';
import { dataBus } from '../../services/lifecycle';
import { FinancialPrivacy, useFinancialScope, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { NativeSystem } from '../../native';
import { useApp } from '../../state/AppContext';
import { SMSService } from '../../services/SMSService';
import { RecipientPref, StudentInput } from '../../types';
import { fmtDate, todayISO } from '../../utils/date';
import { parseAmount, phoneFromContact, validateStudent } from '../../utils/validation';
import { Button, Field, InfoNote, Screen, Segmented, SelectField, Sheet, SmallAction, SwitchRow, TopBar } from '../../components/ui';
import { unlockFinancial } from '../../components/financial';

const EMPTY: StudentInput = {
  name: '', parent_name: '', student_phone: '', parent_phone: '', joining_date: todayISO(), monthly_fee: 0,
  address: '', notes: '', sms_reminders: true, sms_confirmations: true, recipient_pref: 'DEFAULT',
};

export default function StudentFormScreen({ route, navigation }: ScreenProps<'StudentForm'>) {
  const { theme: t, settings } = useApp();
  const id = route.params?.id;
  useFinancialScope(); // the fee field is financial
  const unlocked = useFinancialUnlocked();
  const [f, setF] = useState<StudentInput>(EMPTY);
  const [feeText, setFeeText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [joinEditable, setJoinEditable] = useState(true);
  const [loaded, setLoaded] = useState(!id);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const s = await studentRepo.get(id);
      if (!s) return navigation.goBack();
      setF({
        name: s.name, parent_name: s.parent_name, student_phone: s.student_phone, parent_phone: s.parent_phone, joining_date: s.joining_date,
        monthly_fee: 0, address: s.address, notes: s.notes, sms_reminders: !!s.sms_reminders, sms_confirmations: !!s.sms_confirmations, recipient_pref: s.recipient_pref,
      });
      setJoinEditable(await studentRepo.joiningDateEditable(id));
      setLoaded(true);
    })();
  }, [id, navigation]);

  // The existing fee is financial: only loaded into the form after authentication.
  useEffect(() => {
    if (id && unlocked) studentRepo.getFee(id).then(fee => FinancialPrivacy.isUnlocked() && setFeeText(String(fee)));
    if (id && !unlocked) setFeeText('');
  }, [id, unlocked]);

  const set = <K extends keyof StudentInput>(k: K, v: StudentInput[K]) => setF(p => ({ ...p, [k]: v }));
  const feeLocked = !!id && !unlocked;

  /** Pre-fills name + number from a picked contact; both stay editable. */
  const fromContact = async (who: 'student' | 'parent') => {
    try {
      const c = await NativeSystem.pickContact();
      if (!c) return;
      const number = phoneFromContact(c.number);
      setF(p => (who === 'student'
        ? { ...p, name: c.name || p.name, student_phone: number || p.student_phone }
        : { ...p, parent_name: c.name || p.parent_name, parent_phone: number || p.parent_phone }));
      setErrors(e => {
        const n = { ...e };
        delete n[who === 'student' ? 'name' : 'parent_name'];
        delete n[who === 'student' ? 'student_phone' : 'parent_phone'];
        return n;
      });
    } catch (err: any) {
      Alert.alert('Contacts unavailable', err?.message ?? String(err));
    }
  };

  /** After adding a student: a quick confirmation sheet (message editable for this student), then the SMS goes to the parent. */
  const [welcome, setWelcome] = useState<{ studentId: number; to: string; name: string; message: string } | null>(null);
  const [sendingWelcome, setSendingWelcome] = useState(false);
  const closeWelcome = () => {
    setWelcome(null);
    navigation.goBack();
  };
  const sendWelcomeNow = async () => {
    if (!welcome) return;
    if (!welcome.message.trim()) return Alert.alert('Message is empty');
    setSendingWelcome(true);
    try {
      const queued = await SMSService.sendWelcome(welcome.studentId, welcome.message.trim());
      ToastAndroid.show(queued ? 'Welcome SMS sending…' : 'Welcome SMS was already sent', ToastAndroid.SHORT);
      closeWelcome();
    } catch (err: any) {
      Alert.alert('Welcome SMS not sent', err?.message ?? String(err));
    } finally {
      setSendingWelcome(false);
    }
  };

  const save = async () => {
    const input = { ...f, monthly_fee: parseAmount(feeText) ?? NaN };
    const e = validateStudent(input);
    if (feeLocked) delete e.monthly_fee;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    let newId = 0;
    try {
      if (id) {
        if (feeLocked) input.monthly_fee = await studentRepo.getFee(id);
        await studentRepo.update(id, input);
      } else {
        newId = await studentRepo.create(input);
      }
      await BillingService.sync().catch(() => {});
      dataBus.emit();
      ToastAndroid.show(id ? 'Student updated' : 'Student added', ToastAndroid.SHORT);
      const preview = newId && settings.welcome_prompt === '1' ? await SMSService.welcomePreview(newId).catch(() => null) : null;
      if (preview) setWelcome({ studentId: newId, ...preview });
      else navigation.goBack();
    } catch (err: any) {
      Alert.alert('Could not save', err?.message ?? String(err));
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <Screen><TopBar title="Edit student" onBack={navigation.goBack} /></Screen>;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={undefined}>
      <Screen>
        <TopBar title={id ? 'Edit student' : 'Add student'} onBack={navigation.goBack} />
        <Field label="Student name *" value={f.name} onChangeText={v => set('name', v)} placeholder="Student name" error={errors.name} autoCapitalize="words" />
        <ContactLink label="📇  Pick student from contacts" onPress={() => fromContact('student')} />
        <Field label="Parent / guardian name" value={f.parent_name} onChangeText={v => set('parent_name', v)} placeholder="Parent name" error={errors.parent_name} autoCapitalize="words" />
        <ContactLink label="📇  Pick parent from contacts" onPress={() => fromContact('parent')} />
        <Field label="Parent mobile number" value={f.parent_phone} onChangeText={v => set('parent_phone', v)} placeholder="10-digit mobile" keyboardType="phone-pad" error={errors.parent_phone} maxLength={16} />
        <Field label="Student mobile number" value={f.student_phone} onChangeText={v => set('student_phone', v)} placeholder="10-digit mobile (optional)" keyboardType="phone-pad" error={errors.student_phone} maxLength={16} />
        <SelectField
          label="Joining date *"
          value={fmtDate(f.joining_date)}
          error={errors.joining_date}
          hint={joinEditable ? 'Billing cycles start on this day every month.' : 'Locked: payments or SMS already exist for this student.'}
          onPress={async () => {
            if (!joinEditable) return;
            const d = await NativeSystem.pickDate(f.joining_date);
            if (d) set('joining_date', d);
          }}
        />
        {feeLocked ? (
          <View>
            <Text style={{ color: t.label, fontSize: 11, marginTop: 13, marginBottom: 7 }}>Monthly tuition fee (₹)</Text>
            <Button title="🔒  Authenticate to view / change fee" variant="secondary" onPress={unlockFinancial} />
          </View>
        ) : (
          <Field label="Monthly tuition fee (₹) *" value={feeText} onChangeText={setFeeText} placeholder="e.g. 1500" keyboardType="number-pad" error={errors.monthly_fee}
            hint={id ? 'A changed fee applies to billing cycles that start after today.' : undefined} />
        )}
        <Field label="Address" value={f.address} onChangeText={v => set('address', v)} placeholder="Address" multiline />
        <Field label="Notes" value={f.notes} onChangeText={v => set('notes', v)} placeholder="Class, subjects, timings…" multiline />

        <Text style={{ color: t.text, fontWeight: '700', fontSize: 14, marginTop: 22 }}>SMS for this student</Text>
        <SwitchRow label="Monthly fee reminders" value={f.sms_reminders} onChange={v => set('sms_reminders', v)} />
        <SwitchRow label="Payment confirmations" value={f.sms_confirmations} onChange={v => set('sms_confirmations', v)} />
        <Segmented<RecipientPref>
          label="Send SMS to"
          value={f.recipient_pref}
          onChange={v => set('recipient_pref', v)}
          options={[{ value: 'DEFAULT', label: 'App default' }, { value: 'PARENT', label: 'Parent first' }, { value: 'STUDENT', label: 'Student first' }]}
        />
        <InfoNote text="If the preferred number is missing, the other number is used." />
        <Button title={id ? 'Save changes' : 'Save student'} onPress={save} loading={saving || !!welcome} full />
      </Screen>
      <Sheet visible={!!welcome} onClose={closeWelcome} title="Send welcome SMS?">
        {welcome ? (
          <>
            <Text style={{ color: t.muted, fontSize: 12, marginBottom: 8 }}>To {welcome.name} ({welcome.to}). You can edit the message for this student:</Text>
            <TextInput value={welcome.message} onChangeText={v => setWelcome(w => (w ? { ...w, message: v } : w))} multiline accessibilityLabel="Welcome message"
              style={{ borderWidth: 1, borderColor: t.border, borderRadius: 10, color: t.text, backgroundColor: t.card, padding: 12, minHeight: 130, textAlignVertical: 'top', fontSize: 12.5 }} />
            <Text style={{ color: t.muted, fontSize: 10, marginTop: 5 }}>To change it for every new student, edit the template in SMS settings → C · Welcome message.</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Button title="Not now" variant="secondary" style={{ flex: 1 }} onPress={closeWelcome} />
              <Button title="Send" style={{ flex: 1 }} onPress={sendWelcomeNow} loading={sendingWelcome} />
            </View>
          </>
        ) : null}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

function ContactLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
      <SmallAction title={label} onPress={onPress} />
    </View>
  );
}
