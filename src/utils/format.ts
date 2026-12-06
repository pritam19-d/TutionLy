let currencySymbol = '₹';
export const setCurrencySymbol = (s: string) => {
  currencySymbol = s || '₹';
};

/** Indian digit grouping (1,50,000) without relying on Intl locale data. */
export function groupIN(n: number): string {
  const neg = n < 0;
  const [int, frac] = Math.abs(Math.round(n * 100) / 100).toString().split('.');
  let out = int;
  if (int.length > 3) {
    const last3 = int.slice(-3);
    const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    out = `${rest},${last3}`;
  }
  return (neg ? '-' : '') + out + (frac ? `.${frac.padEnd(2, '0')}` : '');
}

export const money = (n: number | null | undefined) => `${currencySymbol}${groupIN(Number(n || 0))}`;
export const compactMoney = (n: number) =>
  n >= 100000 ? `${currencySymbol}${(n / 100000).toFixed(n % 100000 === 0 ? 0 : 1)}L` : n >= 1000 ? `${currencySymbol}${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : money(n);

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map(x => x[0] || '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

export const studentCode = (id: number) => `STU-${String(id).padStart(4, '0')}`;
export const receiptNo = (id: number) => `TL-${String(id).padStart(6, '0')}`;

export const METHOD_LABEL: Record<string, string> = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank transfer', OTHER: 'Other' };
