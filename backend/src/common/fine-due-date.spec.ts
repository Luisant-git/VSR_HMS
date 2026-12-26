import { describe, expect, it } from 'vitest';
import {
  getFineDueDay,
  getFinePeriods,
  isEligibleFineParent,
  resolveFineThrough,
  sumFineDays,
  toCanonicalDueDate,
} from './fine-due-date';

const dueDate = toCanonicalDueDate(5)!;
const cfg = (billingCycle = 'PREPAID') => ({ collegeDueDate: dueDate, billingCycle });
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d);

describe('monthly fine due day', () => {
  it('stores only the day and reads it back', () => {
    expect(dueDate).toContain('2000-01-05');
    expect(getFineDueDay(dueDate)).toBe(5);
    expect(getFineDueDay('2026-10-05T00:00:00.000Z')).toBe(5);
  });

  it('starts on the 6th when the due day is 5', () => {
    const fee = { billingMonth: '2026-10' };
    expect(sumFineDays(getFinePeriods([fee], cfg(), local(2026, 10, 5)))).toBe(0);
    expect(sumFineDays(getFinePeriods([fee], cfg(), local(2026, 10, 6)))).toBe(1);
  });

  it('repeats for every following month', () => {
    const fees = [{ billingMonth: '2026-10' }, { billingMonth: '2026-11' }];
    expect(sumFineDays(getFinePeriods(fees, cfg(), local(2026, 11, 24)))).toBe(50 + 19);
  });

  it('uses the following month for POSTPAID colleges', () => {
    const fee = { billingMonth: '2026-10' };
    expect(sumFineDays(getFinePeriods([fee], cfg('POSTPAID'), local(2026, 11, 6)))).toBe(1);
  });

  it('clamps the day in short months', () => {
    const feb = toCanonicalDueDate(31)!;
    const fee = { billingMonth: '2026-02' };
    expect(sumFineDays(getFinePeriods([fee], { collegeDueDate: feb }, local(2026, 3, 1)))).toBe(1);
  });

  it('stops counting on a fee payment date', () => {
    const fee = {
      billingMonth: '2026-10',
      fineThrough: local(2026, 11, 5),
    };
    expect(sumFineDays(getFinePeriods([fee], cfg(), local(2026, 11, 24)))).toBe(31);
  });

  it('keeps the longest unpaid fee in a month', () => {
    const fees = [
      { billingMonth: '2026-10', fineThrough: local(2026, 10, 20) },
      { billingMonth: '2026-10' },
    ];
    expect(sumFineDays(getFinePeriods(fees, cfg(), local(2026, 11, 24)))).toBe(50);
  });
});

describe('resolveFineThrough', () => {
  it('stops completed fees on their payment date', () => {
    const [through] = resolveFineThrough(
      [{ status: 'COMPLETED', paidDate: local(2026, 11, 5) }],
      [],
    );
    expect(through).toEqual(local(2026, 11, 5));
  });

  it('never accrues on a completed fee with no payment date', () => {
    const [through] = resolveFineThrough([{ status: 'COMPLETED' }], []);
    expect(through?.getTime()).toBe(0);
  });

  it('allocates oldest payments to pending invoices and marks the clearing date', () => {
    const fees = [
      { id: 'a', status: 'PENDING', amount: 1000, createdAt: local(2026, 10, 1) },
      { id: 'b', status: 'PENDING', amount: 1000, createdAt: local(2026, 11, 1) },
    ];
    const payments = [
      { amount: 400, paidDate: local(2026, 10, 20) },
      { amount: 600, paidDate: local(2026, 11, 5) },
      { amount: 500, paidDate: local(2026, 11, 10) },
    ];

    expect(resolveFineThrough(fees, payments)).toEqual([
      local(2026, 11, 5),
      null, // only ₹500 of the second ₹1000 invoice is paid
    ]);
  });

  it('Sneka.S: OUTSTANDING_PAYMENT settles eligible Outstanding row and never ADVANCE / Security Deposit', () => {
    const fees = [
      {
        id: 'adv-1',
        transactionType: 'ADVANCE',
        description: 'Security Deposit',
        status: 'PENDING',
        amount: 10000,
        createdAt: local(2026, 8, 1),
      },
      {
        id: 'sec-1',
        transactionType: 'SECURITY_DEPOSIT',
        description: 'Hostel Security Deposit',
        status: 'PENDING',
        amount: 5000,
        createdAt: local(2026, 8, 2),
      },
      {
        id: 'out-1',
        transactionType: 'RENT',
        description: 'Outstanding Balance (adjusted from fees sheet)',
        billingMonth: '2026-12',
        status: 'PENDING',
        amount: 3125,
        createdAt: local(2026, 11, 28),
      },
    ];
    const payments = [
      { amount: 199, paidDate: local(2026, 12, 7) },
      { amount: 2926, paidDate: local(2026, 12, 9) },
    ];

    expect(resolveFineThrough(fees, payments)).toEqual([
      null, // ADVANCE skipped
      null, // SECURITY_DEPOSIT skipped
      local(2026, 12, 9), // ₹199 + ₹2,926 = ₹3,125 settled on 09 Dec 2026
    ]);
  });

  it('partial payment reduces only eligible Outstanding invoices oldest-first and skips normal monthly RENT', () => {
    const fees = [
      {
        id: 'adv',
        transactionType: 'ADVANCE',
        description: 'Security Deposit',
        status: 'PENDING',
        amount: 10000,
        createdAt: local(2026, 9, 1),
      },
      {
        id: 'out-oct',
        transactionType: 'RENT',
        description: 'Outstanding Rent for Oct 2026',
        billingMonth: '2026-10',
        status: 'PENDING',
        amount: 5000,
        createdAt: local(2026, 10, 1),
      },
      {
        id: 'out-nov',
        transactionType: 'RENT',
        description: 'Outstanding Rent for Nov 2026',
        billingMonth: '2026-11',
        status: 'PENDING',
        amount: 10000,
        createdAt: local(2026, 11, 1),
      },
      {
        id: 'dec-rent',
        transactionType: 'RENT',
        description: 'Room Rent for December 2026',
        billingMonth: '2026-12',
        status: 'PENDING',
        amount: 6000,
        createdAt: local(2026, 12, 1),
      },
    ];
    const payments = [{ amount: 6000, paidDate: local(2026, 12, 12) }];

    expect(resolveFineThrough(fees, payments)).toEqual([
      null, // ADVANCE untouched
      local(2026, 12, 12), // ₹5,000 oldest Outstanding cleared on 12 Dec
      null, // ₹1,000 applied toward ₹10,000 Outstanding, ₹9,000 still unpaid
      null, // normal monthly RENT untouched by OUTSTANDING_PAYMENT
    ]);
  });
});

describe('Option 2: Outstanding Balance fine eligibility and due-date rules', () => {
  const postpaid15Cfg = {
    collegeDueDate: toCanonicalDueDate(15),
    billingCycle: 'POSTPAID',
  };

  it('Mathumitha.M: excludes generic Outstanding Balance (billingMonth & dueDate null) even with partial payment and Dec createdAt', () => {
    const genericOutstanding = {
      transactionType: 'RENT',
      description: 'Outstanding Balance (adjusted from fees sheet)',
      billingMonth: null,
      dueDate: null,
      status: 'PENDING',
      amount: 15000,
      createdAt: local(2026, 12, 1),
    };
    const novRentPaidOnTime = {
      transactionType: 'RENT',
      description: 'Room Rent for November 2026',
      billingMonth: '2026-11',
      status: 'COMPLETED',
      amount: 6000,
      paidDate: local(2026, 12, 13),
      fineThrough: local(2026, 12, 13),
    };

    expect(isEligibleFineParent(genericOutstanding)).toBe(false);
    expect(isEligibleFineParent(novRentPaidOnTime)).toBe(true);

    // Even if passed directly, generic Outstanding row never falls back to createdAt
    expect(getFinePeriods([genericOutstanding], postpaid15Cfg, local(2026, 12, 26))).toEqual([]);
    // Nov 2026 Rent paid 13 Dec (before 15 Dec POSTPAID due date) => 0 days
    expect(
      sumFineDays(getFinePeriods([novRentPaidOnTime], postpaid15Cfg, local(2026, 12, 26))),
    ).toBe(0);
  });

  it('allows genuine monthly Outstanding Rent/EB rows with explicit billingMonth or dueDate to accrue from original due date', () => {
    const octOutstandingByMonth = {
      transactionType: 'RENT',
      description: 'Outstanding Rent for Oct 2026',
      billingMonth: '2026-10',
      dueDate: null,
      status: 'PENDING',
      amount: 6000,
      createdAt: local(2026, 12, 1),
    };
    const octOutstandingByDueDate = {
      transactionType: 'EB_BILL',
      description: 'Outstanding EB Bill for Oct 2026',
      billingMonth: null,
      dueDate: local(2026, 10, 15),
      status: 'PENDING',
      amount: 300,
      createdAt: local(2026, 12, 1),
    };

    expect(isEligibleFineParent(octOutstandingByMonth)).toBe(true);
    expect(isEligibleFineParent(octOutstandingByDueDate)).toBe(true);

    // POSTPAID 2026-10 -> due 15 Nov 2026; as of 25 Nov 2026 => 10 days (not Dec 2026!)
    const rentPeriods = getFinePeriods([octOutstandingByMonth], postpaid15Cfg, local(2026, 11, 25));
    expect(rentPeriods).toHaveLength(1);
    expect(rentPeriods[0].billingMonth).toBe('2026-10');
    expect(rentPeriods[0].dueDate).toEqual(local(2026, 11, 15));
    expect(rentPeriods[0].days).toBe(10);

    // Explicit dueDate 15 Oct 2026 -> due 15 Oct 2026; as of 25 Oct 2026 => 10 days
    const ebPeriods = getFinePeriods([octOutstandingByDueDate], postpaid15Cfg, local(2026, 10, 25));
    expect(ebPeriods).toHaveLength(1);
    expect(ebPeriods[0].dueDate).toEqual(local(2026, 10, 15));
    expect(ebPeriods[0].days).toBe(10);
  });

  it('keeps normal monthly Rent/EB fine calculation unchanged', () => {
    const decRent = {
      transactionType: 'RENT',
      description: 'Room Rent for December 2026',
      billingMonth: '2026-12',
      status: 'PENDING',
      amount: 6000,
      createdAt: local(2026, 12, 1),
    };
    const prepaid5Cfg = {
      collegeDueDate: toCanonicalDueDate(5),
      billingCycle: 'PREPAID',
    };
    expect(isEligibleFineParent(decRent)).toBe(true);
    const periods = getFinePeriods([decRent], prepaid5Cfg, local(2026, 12, 15));
    expect(periods).toHaveLength(1);
    expect(periods[0].dueDate).toEqual(local(2026, 12, 5));
    expect(periods[0].days).toBe(10);
  });
});
