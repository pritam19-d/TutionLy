import React, { useId } from 'react';
import {
  ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet, Switch, Text, TextInput,
  TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../state/AppContext';
import { font, radius, space } from '../theme';
import { initials } from '../utils/format';

/* ---------- Gradient (replaces CSS linear-gradient) ---------- */
export function Gradient({ from, to, r = 0, angle = 125 }: { from: string; to: string; r?: number; angle?: number }) {
  const id = useId().replace(/:/g, '');
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  const rad = ((angle - 90) * Math.PI) / 180;
  const x = Math.cos(rad) / 2;
  const y = Math.sin(rad) / 2;
  // Measure the parent and draw at explicit pixel size (percentage sizes do not track re-layout reliably).
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== size.w || height !== size.h) setSize({ w: width, h: height });
      }}>
      {size.w > 0 && (
        <Svg width={size.w} height={size.h}>
          <Defs>
            <LinearGradient id={id} x1={0.5 - x} y1={0.5 - y} x2={0.5 + x} y2={0.5 + y}>
              <Stop offset="0" stopColor={from} />
              <Stop offset="1" stopColor={to} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={size.w} height={size.h} rx={r} ry={r} fill={`url(#${id})`} />
        </Svg>
      )}
    </View>
  );
}

/* ---------- Layout ---------- */
export function Screen({ children, refreshing, onRefresh, scroll = true, padBottom = 30 }: {
  children: React.ReactNode; refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; padBottom?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  if (!scroll) return <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>{children}</View>;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.page, paddingBottom: padBottom + insets.bottom }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.primary} colors={[t.primary]} /> : undefined}>
        {children}
      </ScrollView>
    </View>
  );
}

export function BrandHeader({ right }: { right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.header}>
      <View style={styles.brand}>
        <View style={styles.logo}>
          <Gradient from="#A98AFF" to="#6846DC" r={13} angle={135} />
          <Text style={{ fontSize: 22, color: '#fff' }}>✳</Text>
        </View>
        <View>
          <Text style={{ color: t.muted, fontSize: 9, letterSpacing: 1 }}>YOUR TEACHING SPACE</Text>
          <Text style={{ color: t.text, fontSize: 19, fontWeight: '800' }}>
            tution<Text style={{ color: t.primary }}>.ly</Text>
          </Text>
        </View>
      </View>
      {right}
    </View>
  );
}

export function IconButton({ icon, onPress, label }: { icon: string; onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, { backgroundColor: t.card, borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={{ color: t.text, fontSize: 16 }}>{icon}</Text>
    </Pressable>
  );
}

export function TopBar({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.header, { paddingVertical: 14 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
        {onBack && <IconButton icon="‹" label="Back" onPress={onBack} />}
        <Text numberOfLines={1} style={[font.h2, { color: t.text, flex: 1 }]}>{title}</Text>
      </View>
      {right}
    </View>
  );
}

export function PageTitle({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: string }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: 4 }}>
      {eyebrow ? <Text style={[font.eyebrow, { color: t.muted, marginBottom: 7 }]}>{eyebrow}</Text> : null}
      <Text style={[font.h1, { color: t.text, marginBottom: 5 }]}>{title}</Text>
      {subtitle ? <Text style={{ color: t.muted, fontSize: 12, lineHeight: 19 }}>{subtitle}</Text> : null}
    </View>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.card, borderColor: t.border }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.8 }]}>
      {children}
    </Pressable>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const t = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[font.h3, { color: t.text }]}>{title}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: t.link, fontSize: 11 }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ---------- Buttons ---------- */
export function Button({ title, onPress, variant = 'primary', full, small, disabled, loading, icon, style }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; full?: boolean; small?: boolean;
  disabled?: boolean; loading?: boolean; icon?: string; style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const v = {
    primary: { bg: 'transparent', fg: '#FFFFFF', border: 'transparent' },
    secondary: { bg: t.chipBg, fg: t.chipText, border: t.chipBorder },
    danger: { bg: t.dangerBg, fg: t.dangerText, border: t.dangerBorder },
    ghost: { bg: 'transparent', fg: t.link, border: 'transparent' },
  }[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: v.bg, borderColor: v.border, paddingVertical: small ? 8 : 12, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        full && { alignSelf: 'stretch', marginTop: 12 },
        style,
      ]}>
      {variant === 'primary' && <Gradient from={t.btnFrom} to={t.btnTo} r={radius.md} angle={110} />}
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <Text style={{ color: v.fg, fontSize: small ? 11 : 12.5, fontWeight: '700' }}>{icon ? `${icon}  ` : ''}{title}</Text>
      )}
    </Pressable>
  );
}

export function SmallAction({ title, onPress, tone }: { title: string; onPress: () => void; tone?: 'danger' }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}
      style={({ pressed }) => [styles.smallAction, { backgroundColor: tone ? t.dangerBg : t.actionBg, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={{ color: tone ? t.dangerText : t.actionText, fontSize: 11, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

/* ---------- Inputs ---------- */
export function Field({ label, error, hint, style, ...props }: TextInputProps & { label: string; error?: string; hint?: string }) {
  const t = useTheme();
  const [focus, setFocus] = React.useState(false);
  return (
    <View>
      <Text style={[styles.label, { color: t.label }]}>{label}</Text>
      <TextInput
        placeholderTextColor={t.muted}
        accessibilityLabel={label}
        {...props}
        onFocus={e => { setFocus(true); props.onFocus?.(e); }}
        onBlur={e => { setFocus(false); props.onBlur?.(e); }}
        style={[styles.input, { backgroundColor: t.card, color: t.text, borderColor: error ? t.error : focus ? t.primary : t.border },
          props.multiline && { minHeight: 90, textAlignVertical: 'top' }, style as TextStyle]}
      />
      {error ? <Text style={{ color: t.error, fontSize: 11, marginTop: 5 }}>{error}</Text> : hint ? <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 5 }}>{hint}</Text> : null}
    </View>
  );
}

export function SelectField({ label, value, placeholder, onPress, error, hint }: { label: string; value?: string; placeholder?: string; onPress: () => void; error?: string; hint?: string }) {
  const t = useTheme();
  return (
    <View>
      <Text style={[styles.label, { color: t.label }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
        style={[styles.input, { backgroundColor: t.card, borderColor: error ? t.error : t.border, flexDirection: 'row', justifyContent: 'space-between' }]}>
        <Text style={{ color: value ? t.text : t.muted, fontSize: 12.5 }}>{value || placeholder}</Text>
        <Text style={{ color: t.muted }}>▾</Text>
      </Pressable>
      {error ? <Text style={{ color: t.error, fontSize: 11, marginTop: 5 }}>{error}</Text> : hint ? <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 5 }}>{hint}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  const t = useTheme();
  return (
    <View>
      {label ? <Text style={[styles.label, { color: t.label }]}>{label}</Text> : null}
      <View style={[styles.segment, { backgroundColor: t.card, borderColor: t.border }]}>
        {options.map(o => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)}
              style={[styles.segItem, on && { backgroundColor: t.chipBg, borderColor: t.chipBorder, borderWidth: 1 }]}>
              <Text numberOfLines={1} style={{ color: on ? t.chipText : t.muted, fontSize: 11, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const t = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)}
            style={[styles.chip, { backgroundColor: on ? t.chipBg : t.card, borderColor: on ? t.chipBorder : t.border }]}>
            <Text style={{ color: on ? t.chipText : t.muted, fontSize: 11, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function SwitchRow({ label, sub, value, onChange, disabled }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.switchRow, { borderColor: t.border }]}>
      <Pressable style={{ flex: 1, paddingRight: 10 }} disabled={disabled} onPress={() => onChange(!value)} accessible={false}>
        <Text style={{ color: t.text, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
        {sub ? <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 3, lineHeight: 15 }}>{sub}</Text> : null}
      </Pressable>
      <Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange}
        trackColor={{ false: t.border, true: t.secondary }} thumbColor={value ? '#FFFFFF' : t.muted} />
    </View>
  );
}

export function NavRow({ icon, label, sub, onPress, right }: { icon: string; label: string; sub?: string; onPress: () => void; right?: string }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.navRow, { borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.navIcon, { backgroundColor: t.actionBg }]}><Text style={{ fontSize: 15, color: t.actionText }}>{icon}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
        {sub ? <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 2 }}>{sub}</Text> : null}
      </View>
      {right ? <Text style={{ color: t.muted, fontSize: 11, marginRight: 6 }}>{right}</Text> : null}
      <Text style={{ color: t.muted, fontSize: 16 }}>›</Text>
    </Pressable>
  );
}

/* ---------- Display ---------- */
export function Avatar({ name, label }: { name: string; label?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.avatar, { backgroundColor: t.avatarBg }]}>
      <Text style={{ color: t.avatarText, fontWeight: '800', fontSize: 13 }}>{label ?? initials(name)}</Text>
    </View>
  );
}

export function Badge({ text, tone = 'neutral' }: { text: string; tone?: 'success' | 'warning' | 'error' | 'neutral' | 'info' }) {
  const t = useTheme();
  const c = { success: t.success, warning: t.warning, error: t.error, neutral: t.muted, info: t.info }[tone];
  return (
    <View style={[styles.badge, { borderColor: c + '66', backgroundColor: c + '1A' }]}>
      <Text style={{ color: c, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.4 }}>{text}</Text>
    </View>
  );
}

export function ListRow({ title, lines, left, right, onPress, accessibilityLabel }: {
  title: string; lines?: (string | React.ReactNode)[]; left?: React.ReactNode; right?: React.ReactNode; onPress?: () => void; accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.row, { backgroundColor: t.card, borderColor: t.border, opacity: pressed ? 0.8 : 1 }]}>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: t.text, fontSize: 12.5, fontWeight: '700' }}>{title}</Text>
        {lines?.map((l, i) =>
          typeof l === 'string' ? <Text key={i} numberOfLines={2} style={{ color: t.muted, fontSize: 10.5, marginTop: 4 }}>{l}</Text> : <View key={i} style={{ marginTop: 4 }}>{l}</View>,
        )}
      </View>
      {right}
    </Pressable>
  );
}

export function Empty({ text, icon = '✦' }: { text: string; icon?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 22 }}>
      <Text style={{ fontSize: 22, color: t.primary, marginBottom: 6 }}>{icon}</Text>
      <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <View style={styles.progress}>
      <View style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, height: '100%', backgroundColor: '#78E4B3', borderRadius: 20 }} />
    </View>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: t.overlay }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { backgroundColor: t.card, paddingBottom: 22 + insets.bottom }]}>
        <View style={styles.sheetHead}>
          <Text style={[font.h2, { color: t.text }]}>{title}</Text>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={[styles.closeBtn, { backgroundColor: t.actionBg }]}>
            <Text style={{ color: t.text }}>✕</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function OptionList<T extends string>({ options, value, onSelect }: { options: { value: T; label: string; sub?: string }[]; value?: T; onSelect: (v: T) => void }) {
  const t = useTheme();
  return (
    <View>
      {options.map(o => (
        <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => onSelect(o.value)}
          style={[styles.option, { borderColor: o.value === value ? t.primary : t.border, backgroundColor: o.value === value ? t.chipBg : 'transparent' }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 12.5, fontWeight: '600' }}>{o.label}</Text>
            {o.sub ? <Text style={{ color: t.muted, fontSize: 10.5, marginTop: 2 }}>{o.sub}</Text> : null}
          </View>
          {o.value === value ? <Text style={{ color: t.primary }}>✓</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function InfoNote({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warning' | 'error' }) {
  const t = useTheme();
  const c = tone === 'warning' ? t.warning : tone === 'error' ? t.error : t.link;
  return (
    <View style={[styles.note, { borderColor: c + '55', backgroundColor: c + '14' }]}>
      <Text style={{ color: c, fontSize: 11, lineHeight: 16 }}>{text}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 20 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  iconBtn: { borderWidth: 1, borderRadius: 12, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: 14 },
  section: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 12 },
  btn: { borderRadius: radius.md, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center', borderWidth: 1, overflow: 'hidden', minHeight: 40 },
  smallAction: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  label: { fontSize: 11, marginTop: 13, marginBottom: 7 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 12.5, alignItems: 'center' },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 11, padding: 3, gap: 3 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8, borderColor: 'transparent' },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 },
  switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  navIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  badge: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 9, borderWidth: 1, borderRadius: 14 },
  progress: { backgroundColor: 'rgba(255,255,255,0.21)', height: 7, borderRadius: 20, marginTop: 14, marginBottom: 7, overflow: 'hidden' },
  sheet: { borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, padding: 22, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  closeBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 9 },
  option: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8 },
  note: { borderWidth: 1, borderRadius: 12, padding: 11, marginVertical: 8 },
});
