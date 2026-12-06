import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useData } from '../../hooks/useData';
import { useTheme } from '../../state/AppContext';
import { studentRepo, StudentFilter, StudentSort } from '../../database/repositories/studentRepo';
import { db } from '../../database/db';
import { useFinancialData, useFinancialUnlocked } from '../../services/FinancialPrivacyService';
import { Avatar, Badge, Button, Chips, Empty, ListRow, OptionList, PageTitle, Screen, Sheet, SmallAction, BrandHeader, IconButton } from '../../components/ui';
import { Money } from '../../components/financial';
import { studentCode } from '../../utils/format';
import { fmtDate } from '../../utils/date';

const SORTS: { value: StudentSort; label: string; financial?: boolean }[] = [
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'joining_desc', label: 'Joining date (newest first)' },
  { value: 'joining_asc', label: 'Joining date (oldest first)' },
  { value: 'fee_desc', label: 'Monthly fee (high → low)', financial: true },
  { value: 'fee_asc', label: 'Monthly fee (low → high)', financial: true },
];

export default function StudentsScreen() {
  const t = useTheme();
  const nav = useNavigation<any>();
  const unlocked = useFinancialUnlocked();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StudentFilter>('ALL');
  const [sort, setSort] = useState<StudentSort>('name');
  const [sortOpen, setSortOpen] = useState(false);
  const effectiveSort = !unlocked && sort.startsWith('fee') ? 'name' : sort;
  const { data, refresh, refreshing } = useData(() => studentRepo.list({ search, filter, sort: effectiveSort }), [search, filter, effectiveSort]);
  const fees = useFinancialData(async () => {
    const rows = await db().query<{ id: number; monthly_fee: number }>('SELECT id, monthly_fee FROM students');
    return new Map(rows.map(r => [r.id, r.monthly_fee]));
  });

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <BrandHeader right={<IconButton icon="⇅" label="Sort students" onPress={() => setSortOpen(true)} />} />
      <PageTitle eyebrow="YOUR CLASSROOM" title="Students 👩‍🎓" subtitle="Manage all your learners." />
      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 16 }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name or phone..."
          placeholderTextColor={t.muted}
          accessibilityLabel="Search students"
          style={{ flex: 1, backgroundColor: t.card, color: t.text, borderColor: t.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 12.5 }}
        />
        <Button title="＋ Add" onPress={() => nav.navigate('StudentForm')} />
      </View>
      <Chips
        value={filter}
        onChange={setFilter}
        options={[{ value: 'ALL', label: 'All' }, { value: 'ACTIVE', label: 'Active' }, { value: 'PAUSED', label: 'Paused' }, { value: 'ARCHIVED', label: 'Archived' }]}
      />
      <Text style={{ color: t.muted, fontSize: 10.5, marginVertical: 10 }}>
        {data?.length ?? 0} student{data?.length === 1 ? '' : 's'} · sorted by {SORTS.find(s => s.value === effectiveSort)?.label.toLowerCase()}
      </Text>
      {data?.length ? (
        data.map(s => (
          <ListRow
            key={s.id}
            title={s.name}
            accessibilityLabel={`${s.name}, ${s.status === 'ACTIVE' ? 'active' : 'paused'}`}
            onPress={() => nav.navigate('StudentDetails', { id: s.id })}
            left={<Avatar name={s.name} />}
            lines={[
              `${studentCode(s.id)} · ${s.parent_phone || s.student_phone}`,
              <Text style={{ color: t.muted, fontSize: 10.5 }}>
                Joined {fmtDate(s.joining_date)} · <Money value={fees.data?.get(s.id)} style={{ color: t.muted, fontSize: 10.5 }} /> monthly
              </Text>,
            ]}
            right={
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                {s.archived_at ? <Badge text="ARCHIVED" /> : s.status === 'PAUSED' ? <Badge text="PAUSED" tone="warning" /> : <Badge text="ACTIVE" tone="success" />}
                <SmallAction title="View" onPress={() => nav.navigate('StudentDetails', { id: s.id })} />
              </View>
            }
          />
        ))
      ) : (
        <Empty text={search ? 'No students found.' : filter === 'ALL' ? 'No students yet. Tap “＋ Add” to create one.' : 'No students in this list.'} icon="♙" />
      )}
      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} title="Sort students">
        <OptionList
          value={effectiveSort}
          options={SORTS.filter(s => !s.financial || unlocked).map(s => ({ value: s.value, label: s.label }))}
          onSelect={v => {
            setSort(v);
            setSortOpen(false);
          }}
        />
        {!unlocked && <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 4 }}>Sorting by fee is available after viewing financial details.</Text>}
      </Sheet>
    </Screen>
  );
}
