import { settingsRepo } from '../database/repositories/settingsRepo';
import { NativePdf, NativeSystem } from '../native';
import { fmtDate } from '../utils/date';
import { groupIN, METHOD_LABEL, receiptNo } from '../utils/format';
import { PaymentService } from './PaymentService';

/** PDF receipts are generated natively (android.graphics.pdf) into the app cache, then previewed/saved/shared. */
export const ReceiptService = {
  async spec(paymentId: number) {
    const d = await PaymentService.details(paymentId);
    if (!d) throw new Error('Payment not found');
    const s = await settingsRepo.all();
    const m = (n: number) => `Rs. ${groupIN(n)}`;
    const adv = (d.group_months ?? 0) > 1;
    const remaining = adv ? d.group_last_balance ?? 0 : d.fee - d.paid_before - d.amount;
    const amount = adv ? d.group_total ?? d.amount : d.amount;
    return {
      fileName: `Receipt_${receiptNo(d.id)}`,
      title: 'PAYMENT RECEIPT',
      subtitle: `${receiptNo(d.id)} · ${fmtDate(d.payment_date)}`,
      brand: [s.center_name, s.teacher_name].filter(Boolean).join(' · '),
      blocks: [
        { t: 'amount', label: d.voided_at ? 'Amount received (VOIDED)' : 'Amount received', value: m(amount), sub: adv ? `For ${d.group_months} months` : remaining <= 0 ? 'Cycle fully paid' : `Balance ${m(Math.max(0, remaining))}` },
        {
          t: 'kv',
          rows: [
            ['Receipt number', receiptNo(d.id)],
            ['Teacher', s.teacher_name],
            ...(s.center_name ? [['Tuition centre', s.center_name]] : []),
            ['Student', d.student_name],
            ['Parent / guardian', d.parent_name || '—'],
            ['Payment date', fmtDate(d.payment_date)],
            ['Payment method', METHOD_LABEL[d.method]],
            ['Billing period', adv ? `${fmtDate(d.group_start)} – ${fmtDate(d.group_end)} (${d.group_months} months)` : `${fmtDate(d.start_date)} – ${fmtDate(d.end_date)}`],
            ['Monthly fee', m(d.fee)],
            [adv ? 'Remaining balance (last month)' : 'Remaining balance (this cycle)', m(Math.max(0, remaining))],
            ...(d.notes ? [['Notes', d.notes]] : []),
          ],
        },
        { t: 'text', text: 'This is a computer-generated receipt and does not require a signature.' },
      ],
      footer: 'Generated offline by Tution.ly',
    };
  },

  async create(paymentId: number) {
    const spec = await this.spec(paymentId);
    const path = await NativePdf.create(spec);
    return { path, fileName: `${spec.fileName}.pdf` };
  },

  preview: (path: string) => NativePdf.preview(path),
  save: (path: string, fileName: string) => NativeSystem.saveDocument(fileName, 'application/pdf', null, path),
  share: (path: string) => NativeSystem.shareFile(path, 'application/pdf', 'Share receipt'),
};
