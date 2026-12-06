import React from 'react';
import { ScreenProps } from '../../navigation/types';
import { ReceiptService } from '../../services/ReceiptService';
import { useFinancialData, useFinancialScope } from '../../services/FinancialPrivacyService';
import { Screen, TopBar } from '../../components/ui';
import { FinancialGate } from '../../components/financial';
import { PdfPreview } from '../../components/PdfPreview';

export default function ReceiptScreen({ route, navigation }: ScreenProps<'Receipt'>) {
  const { paymentId } = route.params;
  useFinancialScope();
  const { data } = useFinancialData(() => ReceiptService.create(paymentId), [paymentId]);
  return (
    <Screen>
      <TopBar title="PDF receipt" onBack={navigation.goBack} />
      <FinancialGate autoPrompt onCancel={navigation.goBack}>
        {data ? <PdfPreview path={data.path} fileName={data.fileName} /> : null}
      </FinancialGate>
    </Screen>
  );
}
