export type FineKey = 'rent' | 'mess' | 'eb';

export const LATE_FINE_RE = /late fine accumulation/i;
export const LATE_FINE_TAG_RE = /late fine accumulation\s*-\s*(rent|mess|eb)\b/i;

export const roundMoney = (value: number) => Math.round(value * 100) / 100;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const formatBillingMonthShortLabel = (monthStr?: string | null): string => {
  const match = String(monthStr || '').trim().match(/^(\d{4})-(\d{1,2})$/);
  if (!match) return '';
  const m = Number(match[2]);
  if (m < 1 || m > 12) return '';
  return `${SHORT_MONTHS[m - 1]} ${match[1]}`;
};

export const startOfDay = (value: Date | string) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

export const fineKeyFromDescription = (
  description?: string | null,
): FineKey | null => {
  const match = String(description || '').match(LATE_FINE_TAG_RE);
  return match ? (match[1].toLowerCase() as FineKey) : null;
};

/** Extract the line-level Discount amount from completed fee description metadata. */
export const parseLineDiscount = (description?: string | null): number => {
  const match = String(description || '').match(/(?:^|\|)\s*Discount:\s*([^|]+)/i);
  if (!match) return 0;
  const parsed = Number(match[1].replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? roundMoney(parsed) : 0;
};

/**
 * Total fine credit settled by a COMPLETED fine row: net cash collected (`amount`)
 * plus any line-level `Discount:` recorded in description metadata.
 */
export const getSettledFineAmount = (row: {
  amount?: number | string | null;
  description?: string | null;
}): number => {
  const net = Math.max(0, Number(row?.amount) || 0);
  const discount = parseLineDiscount(row?.description);
  return roundMoney(net + discount);
};

/** Resolve YYYY-MM billing month from `billingMonth`, description `(Mon YYYY)` / `YYYY-MM`, or `dueDate`. */
export const resolveFineBillingMonth = (row: {
  billingMonth?: string | null;
  description?: string | null;
  dueDate?: Date | string | null;
}): string | null => {
  const explicit = String(row?.billingMonth || '').trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(explicit)) return explicit;

  const desc = String(row?.description || '');
  const ymMatch = desc.match(/\b(\d{4})-(0[1-9]|1[0-2])\b/);
  if (ymMatch) return `${ymMatch[1]}-${ymMatch[2]}`;

  const monthLabelMatch = desc.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})\b/i,
  );
  if (monthLabelMatch) {
    const idx = SHORT_MONTHS.findIndex(
      (m) => m.toLowerCase() === monthLabelMatch[1].slice(0, 3).toLowerCase(),
    );
    if (idx >= 0) {
      return `${monthLabelMatch[2]}-${String(idx + 1).padStart(2, '0')}`;
    }
  }

  if (row?.dueDate) {
    const d = new Date(row.dueDate);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
  }

  return null;
};

export interface TieredFineResult {
  amount: number;
  regularDays: number;
  doubledDays: number;
  isDoubled: boolean;
  effectiveRate: number;
}

/**
 * Checks whether the student has older unpaid dues from previous cycles.
 * Kept for informational context; never triggers rate doubling.
 */
export function hasOlderUnpaidDues(
  pendingTransactions: any[],
  currentDueDate?: Date | null,
): boolean {
  if (!pendingTransactions || pendingTransactions.length === 0) return false;
  const nonFinePending = pendingTransactions.filter(
    (item) =>
      String(item.transactionType || '').toUpperCase() !== 'FINE' &&
      item.status === 'PENDING',
  );
  if (nonFinePending.length === 0) return false;

  const hasBacklog = nonFinePending.some((item) =>
    /^\s*outstanding\b/i.test(String(item.description || '')),
  );
  if (hasBacklog) return true;

  const distinctMonths = new Set(
    nonFinePending.map((item) => item.billingMonth).filter(Boolean),
  );
  if (distinctMonths.size > 1) return true;

  if (currentDueDate) {
    const curDue = startOfDay(currentDueDate);
    const curMonthKey = curDue.getFullYear() * 12 + curDue.getMonth();
    const hasPriorMonthDue = nonFinePending.some((item) => {
      if (!item.dueDate) return false;
      const itemDue = startOfDay(item.dueDate);
      const itemMonthKey = itemDue.getFullYear() * 12 + itemDue.getMonth();
      return itemMonthKey < curMonthKey;
    });
    if (hasPriorMonthDue) return true;
  }

  return false;
}

/**
 * Continuous daily fine calculation (1x daily rate, never doubled).
 * Every overdue day past a month's due date accrues at the standard daily rate
 * until settled.
 */
export function calculateContinuousFine(
  days: number,
  dailyRate: number,
): TieredFineResult {
  if (days <= 0 || dailyRate <= 0) {
    return {
      amount: 0,
      regularDays: 0,
      doubledDays: 0,
      isDoubled: false,
      effectiveRate: dailyRate,
    };
  }

  return {
    amount: roundMoney(days * dailyRate),
    regularDays: days,
    doubledDays: 0,
    isDoubled: false,
    effectiveRate: dailyRate,
  };
}

/**
 * Preserved signature for callers; delegates to continuous 1x fine calculation
 * (rate doubling is disabled).
 */
export function calculateTieredFine(
  days: number,
  dailyRate: number,
  _hasOlderDue: boolean = false,
): TieredFineResult {
  return calculateContinuousFine(days, dailyRate);
}

export function formatFineDescription(
  label: string,
  days: number,
  rate: number,
  calc?: {
    monthLabel?: string;
    isDoubled?: boolean;
    regularDays?: number;
    doubledDays?: number;
    effectiveRate?: number;
  },
): string {
  const monthSuffix = calc?.monthLabel ? ` (${calc.monthLabel})` : '';
  return `Late fine accumulation - ${label}${monthSuffix} for ${days} days overdue (₹${rate}/day)`;
}
