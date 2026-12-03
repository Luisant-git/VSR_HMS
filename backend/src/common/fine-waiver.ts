import type { FineKey } from '../fees/fine-calculator';

export interface FineWaiverLike {
  billingMonth?: string | null;
  feeType?: string | null;
}

const normalizeKey = (value?: string | null): string =>
  String(value || '').trim().toLowerCase();

/**
 * Build a lookup of waived (fee type, billing month) pairs.
 * Billing month is stored as YYYY-MM and is the month the fee belongs to,
 * not the month in which it becomes due (important for POSTPAID colleges).
 */
export const buildFineWaiverSet = (waivers: FineWaiverLike[] | null | undefined) => {
  const set = new Set<string>();
  for (const waiver of waivers || []) {
    const key = normalizeKey(waiver.feeType);
    const month = String(waiver.billingMonth || '').trim();
    if (key && month) set.add(`${key}:${month}`);
  }
  return set;
};

export const isFinePeriodWaived = (
  waivers: Set<string>,
  key: FineKey,
  billingMonth?: string | null,
) => {
  const month = String(billingMonth || '').trim();
  return Boolean(month) && waivers.has(`${key}:${month}`);
};
