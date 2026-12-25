import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FineCronService } from './fine-cron.service';

const DUE_DAY_5 = '2000-01-05T00:00:00.000Z';
const DUE_DAY_31 = '2000-01-31T00:00:00.000Z';

function createService(now: Date, college: Record<string, unknown>, transactions: unknown[]) {
  vi.useFakeTimers();
  vi.setSystemTime(now);

  const createdFines: Array<Record<string, unknown>> = [];
  const updatedFines: Array<Record<string, unknown>> = [];

  const prisma = {
    college: { findMany: vi.fn().mockResolvedValue([college]) },
    student: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'stu-1', regNo: 'S1', status: 'Active', transactions },
      ]),
    },
    feeTransaction: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockImplementation(async ({ data }) => {
        createdFines.push(data);
        return { id: `fine-${createdFines.length}`, ...data };
      }),
      update: vi.fn().mockImplementation(async ({ data }) => {
        updatedFines.push(data);
        return data;
      }),
      delete: vi.fn().mockResolvedValue({}),
    },
  };

  const service = new FineCronService(prisma as never);
  return { service, prisma, createdFines, updatedFines };
}

function college(overrides: Record<string, unknown> = {}) {
  return {
    id: 'col-1',
    dueDate: new Date(DUE_DAY_5),
    billingCycle: 'PAY_AS_YOU_GO',
    fineMaster: { rentFine: 10, messFine: 10, ebFine: 10 },
    ...overrides,
  };
}

function rentFee(overrides: Record<string, unknown> = {}) {
  return {
    id: 'fee-1',
    transactionType: 'RENT',
    status: 'PENDING',
    amount: 1000,
    billingMonth: '2026-08',
    ...overrides,
  };
}

function outstandingPayment(amount: number, paidDate: Date) {
  return {
    id: `pay-${paidDate.getTime()}`,
    transactionType: 'OUTSTANDING_PAYMENT',
    status: 'COMPLETED',
    amount,
    paidDate,
  };
}

describe('FineCronService monthly recurring fines', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the fine the day after the configured day and repeats every month', async () => {
    const fee = rentFee();

    const onDueDate = createService(new Date(2026, 7, 5, 12), college(), [fee]);
    await onDueDate.service.handleDailyFines();
    expect(onDueDate.createdFines).toHaveLength(0);

    const dayAfter = createService(new Date(2026, 7, 6, 12), college(), [fee]);
    await dayAfter.service.handleDailyFines();
    expect(dayAfter.createdFines).toMatchObject([
      { amount: 10, description: expect.stringContaining('1 days overdue') },
    ]);

    const nextMonth = createService(new Date(2026, 8, 6, 12), college(), [fee]);
    await nextMonth.service.handleDailyFines();
    expect(nextMonth.createdFines).toMatchObject([
      { amount: 320, description: expect.stringContaining('32 days overdue') },
    ]);
  });

  it('clamps the due day to the last day of shorter months', async () => {
    const juneFee = rentFee({ billingMonth: '2026-06' });
    const config = college({ dueDate: new Date(DUE_DAY_31) });

    const onClampedDay = createService(new Date(2026, 5, 30, 12), config, [juneFee]);
    await onClampedDay.service.handleDailyFines();
    expect(onClampedDay.createdFines).toHaveLength(0);

    const dayAfter = createService(new Date(2026, 6, 1, 12), config, [juneFee]);
    await dayAfter.service.handleDailyFines();
    expect(dayAfter.createdFines).toMatchObject([
      { amount: 10, description: expect.stringContaining('1 days overdue') },
    ]);
  });

  it('does not fine a fee that is already paid', async () => {
    const paid = rentFee({ status: 'COMPLETED' });

    const result = createService(new Date(2026, 8, 10, 12), college(), [paid]);
    await result.service.handleDailyFines();
    expect(result.createdFines).toHaveLength(0);
    expect(result.updatedFines).toHaveLength(0);
  });

  it('shifts POSTPAID fees to the following month before applying the day', async () => {
    const fee = rentFee();
    const config = college({ billingCycle: 'POSTPAID' });

    const onDueDate = createService(new Date(2026, 8, 5, 12), config, [fee]);
    await onDueDate.service.handleDailyFines();
    expect(onDueDate.createdFines).toHaveLength(0);

    const dayAfter = createService(new Date(2026, 8, 6, 12), config, [fee]);
    await dayAfter.service.handleDailyFines();
    expect(dayAfter.createdFines).toMatchObject([
      { amount: 10, description: expect.stringContaining('1 days overdue') },
    ]);
  });

  it('charges a late-paid fee only up to its payment date', async () => {
    const paid = rentFee({
      status: 'COMPLETED',
      paidDate: new Date(2026, 8, 5), // Aug fee, paid on Sep 5: 31 days
    });

    const result = createService(new Date(2026, 8, 10, 12), college(), [paid]);
    await result.service.handleDailyFines();
    expect(result.createdFines).toMatchObject([
      { amount: 310, description: expect.stringContaining('31 days overdue') },
    ]);
  });

  it('stops an outstanding invoice when the final partial payment clears it', async () => {
    const invoice = rentFee({ description: 'Outstanding Rent for Aug 2026' });
    const payments = [
      outstandingPayment(400, new Date(2026, 7, 20)),
      outstandingPayment(600, new Date(2026, 8, 5)),
    ];

    const result = createService(new Date(2026, 8, 10, 12), college(), [invoice, ...payments]);
    await result.service.handleDailyFines();
    expect(result.createdFines).toMatchObject([
      { amount: 310, description: expect.stringContaining('31 days overdue') },
    ]);
  });

  it('does not fine a fee paid on or before the due day', async () => {
    const paid = rentFee({
      status: 'COMPLETED',
      paidDate: new Date(2026, 7, 5),
    });

    const result = createService(new Date(2026, 8, 10, 12), college(), [paid]);
    await result.service.handleDailyFines();
    expect(result.createdFines).toHaveLength(0);
  });

  it('tracks separate monthly fine rows continuously at 1x rate across months without doubling', async () => {
    const novFee = rentFee({ id: 'fee-nov', billingMonth: '2026-11' });
    const decFee = rentFee({ id: 'fee-dec', billingMonth: '2026-12' });
    const config = college({
      billingCycle: 'POSTPAID',
      fineMaster: { rentFine: 50, messFine: 0, ebFine: 0 },
    });

    // As of Jan 10, 2027:
    // - Nov 2026 was due Dec 5, 2026 -> 36 days @ 50 = 1800 (no doubling)
    // - Dec 2026 was due Jan 5, 2027 -> 5 days @ 50 = 250
    const result = createService(new Date(2027, 0, 10, 12), config, [novFee, decFee]);
    await result.service.handleDailyFines();

    expect(result.createdFines).toHaveLength(2);
    expect(result.createdFines[0]).toMatchObject({
      billingMonth: '2026-11',
      amount: 1800,
      description: expect.stringContaining('Nov 2026'),
    });
    expect(result.createdFines[1]).toMatchObject({
      billingMonth: '2026-12',
      amount: 250,
      description: expect.stringContaining('Dec 2026'),
    });
  });

  it('does not recreate fines when completed fines were settled via full or partial discount (Lakshmi Priya.S & Nithya Sree L.P)', async () => {
    const config = college({
      billingCycle: 'PREPAID',
      fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 },
    });

    // Full discount (Lakshmi Priya.S pattern: Original 200/40, Discount 200/40, net amount 0)
    const fullDiscountTxs = [
      rentFee({
        id: 'rent-9',
        billingMonth: '2026-12',
        status: 'COMPLETED',
        amount: 13000,
        paidDate: new Date(2026, 11, 9),
      }),
      {
        id: 'eb-9',
        transactionType: 'EB_BILL',
        status: 'COMPLETED',
        amount: 588,
        dueDate: new Date(2026, 11, 10),
        paidDate: new Date(2026, 11, 9),
        description: 'EB Bill for 2026-11',
      },
      {
        id: 'fine-rent-9',
        transactionType: 'FINE',
        status: 'COMPLETED',
        amount: 0,
        billingMonth: '2026-12',
        description:
          'Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | Original Amount: 200 | Discount: 200 | Pending Balance: 0',
      },
      {
        id: 'fine-eb-9',
        transactionType: 'FINE',
        status: 'COMPLETED',
        amount: 0,
        billingMonth: '2026-12',
        description:
          'Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | Original Amount: 40 | Discount: 40 | Pending Balance: 0',
      },
    ];

    const fullRes = createService(new Date(2026, 11, 25, 12), config, fullDiscountTxs);
    await fullRes.service.handleDailyFines();
    expect(fullRes.createdFines).toHaveLength(0);

    // Partial discount (Nithya Sree L.P pattern: net 165.60 + discount 34.40 = 200)
    const partialDiscountTxs = [
      rentFee({
        id: 'rent-15',
        billingMonth: '2026-12',
        status: 'COMPLETED',
        amount: 5382.06,
        paidDate: new Date(2026, 11, 9),
      }),
      {
        id: 'fine-rent-15',
        transactionType: 'FINE',
        status: 'COMPLETED',
        amount: 165.6,
        billingMonth: '2026-12',
        description:
          'Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | Original Amount: 200 | Discount: 34.4 | Pending Balance: 0',
      },
      {
        id: 'stale-residual-15',
        transactionType: 'FINE',
        status: 'PENDING',
        amount: 34.4,
        billingMonth: '2026-12',
        description: 'Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day)',
      },
    ];

    const partialRes = createService(new Date(2026, 11, 25, 12), config, partialDiscountTxs);
    await partialRes.service.handleDailyFines();
    expect(partialRes.createdFines).toHaveLength(0);
    expect(partialRes.prisma.feeTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stale-residual-15'] } },
    });
  });

  it('cleans up stale pending fines when expected fine is ₹0 or bill is fully discounted to ₹0 (Sharmili.S, Akshaya princila.C, Anusuya.R)', async () => {
    const dueDay15 = '2000-01-15T00:00:00.000Z';
    const config = college({
      dueDate: new Date(dueDay15),
      billingCycle: 'POSTPAID',
      fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 },
    });

    // Sharmili.S pattern: expectedByType.size === 0, stale pending Rent fine remains
    const sharmiliTxs = [
      rentFee({
        id: 'rent-42',
        billingMonth: '2026-11',
        status: 'COMPLETED',
        amount: 5000,
        paidDate: new Date(2026, 11, 15),
      }),
      {
        id: 'stale-rent-42',
        transactionType: 'FINE',
        status: 'PENDING',
        amount: 100,
        billingMonth: '2026-11',
        description: 'Late fine accumulation - Rent (Nov 2026) for 2 days overdue (₹50/day)',
      },
    ];
    const sharmiliRes = createService(new Date(2026, 11, 25, 12), config, sharmiliTxs);
    await sharmiliRes.service.handleDailyFines();
    expect(sharmiliRes.prisma.feeTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stale-rent-42'] } },
    });

    // Akshaya princila.C + Anusuya.R pattern: Rent is still unpaid (legitimate), EB is ₹0-net discounted -> stale EB fine removed
    const mixedTxs = [
      rentFee({
        id: 'rent-73',
        billingMonth: '2026-11',
        status: 'PENDING',
        amount: 5500,
      }),
      {
        id: 'eb-anusuya',
        transactionType: 'EB_BILL',
        status: 'COMPLETED',
        amount: 0,
        dueDate: new Date(2026, 11, 16),
        paidDate: new Date(2026, 11, 22),
        description: 'EB Bill for 2026-11 | Original Amount: 178 | Discount: 178 | Pending Balance: 0',
      },
      {
        id: 'stale-eb-73',
        transactionType: 'FINE',
        status: 'PENDING',
        amount: 70,
        billingMonth: '2026-12',
        description: 'Late fine accumulation - EB (Dec 2026) for 7 days overdue (₹10/day)',
      },
    ];
    const mixedRes = createService(new Date(2026, 11, 25, 12), config, mixedTxs);
    await mixedRes.service.handleDailyFines();
    expect(mixedRes.prisma.feeTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stale-eb-73'] } },
    });
    // Legitimate unpaid Rent fine is still created
    expect(mixedRes.createdFines).toMatchObject([
      { billingMonth: '2026-11', amount: 500 },
    ]);
  });

  it('does not recreate a manually deleted fine when FineWaiver exists across repeated cron runs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 25, 12));

    const prisma = {
      college: {
        findMany: vi.fn().mockResolvedValue([
          college({ fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 } }),
        ]),
      },
      student: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'stu-waived',
            regNo: 'HST-2026-041',
            status: 'In',
            transactions: [rentFee({ billingMonth: '2026-12', amount: 8500 })],
            fineWaivers: [{ billingMonth: '2026-12', feeType: 'rent' }],
          },
        ]),
      },
      feeTransaction: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };

    const service = new FineCronService(prisma as never);
    await service.handleDailyFines();
    await service.handleDailyFines();

    expect(prisma.feeTransaction.create).not.toHaveBeenCalled();
  });
});
