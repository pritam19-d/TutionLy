import React, { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, StyleProp, Text, TextStyle, View } from 'react-native';
import { FinancialPrivacy, useFinancialUnlocked } from '../services/FinancialPrivacyService';
import { useTheme } from '../state/AppContext';
import { money } from '../utils/format';
import { Button, Card } from './ui';

const MASK = '₹ ••••';

/** Renders an amount only while the financial session is unlocked. Masked values expose nothing to accessibility. */
export function Money({ value, style, prefix = '' }: { value: number | null | undefined; style?: StyleProp<TextStyle>; prefix?: string }) {
  const ok = useFinancialUnlocked();
  const show = ok && value !== null && value !== undefined;
  return (
    <Text style={style} accessibilityLabel={show ? undefined : 'Hidden amount'}>
      {show ? `${prefix}${money(value)}` : MASK}
    </Text>
  );
}

export async function unlockFinancial(): Promise<boolean> {
  try {
    return await FinancialPrivacy.unlock();
  } catch (e: any) {
    Alert.alert('Screen lock required', e?.message ?? 'Authentication is not available.');
    return false;
  }
}

export function LockedCard({ message = 'Authenticate to view financial details', compact }: { message?: string; compact?: boolean }) {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <Card style={{ alignItems: 'center', paddingVertical: compact ? 14 : 24, marginVertical: 8 }}>
      <Text style={{ fontSize: compact ? 18 : 26, marginBottom: 6 }} accessibilityElementsHidden>🔒</Text>
      <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center', marginBottom: 4 }}>{message}</Text>
      <Button
        title="View Financial Details"
        small={compact}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          await unlockFinancial();
          setBusy(false);
        }}
        style={{ marginTop: 8, paddingHorizontal: 22 }}
      />
    </Card>
  );
}

/**
 * Wraps a whole financial screen. Children are not mounted until the financial session is unlocked.
 * With autoPrompt the Android prompt opens on entry; on cancel/failure `onCancel` (e.g. goBack) runs.
 */
export function FinancialGate({ children, autoPrompt, onCancel, message }: {
  children: React.ReactNode; autoPrompt?: boolean; onCancel?: () => void; message?: string;
}) {
  const ok = useFinancialUnlocked();
  // Prompt once each time the screen gains focus while locked; cancelling never re-prompts in a loop.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (autoPrompt && !FinancialPrivacy.isUnlocked()) {
        const h = setTimeout(() => {
          if (!active) return;
          unlockFinancial().then(success => {
            if (!success && active) onCancel?.();
          });
        }, 350);
        return () => {
          active = false;
          clearTimeout(h);
        };
      }
      return () => {
        active = false;
      };
    }, [autoPrompt, onCancel]),
  );
  if (!ok) return <LockedCard message={message} />;
  return <View>{children}</View>;
}

export function FinancialOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return useFinancialUnlocked() ? <>{children}</> : <>{fallback}</>;
}
