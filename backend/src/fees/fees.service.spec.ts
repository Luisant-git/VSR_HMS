import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { FeesService } from './fees.service';

type FakeRow = {
  id: string;
  studentId: string;
  transactionType: string;
  amount: number;
  description: string | null;
  status: string;
  paymentMode?: string | null;
  paidDate?: Date | null;
  dueDate?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const matchesWhere = (row: FakeRow, where: any = {}) => {
  for (const [key, value] of Object.entries(where)) {
    if (key === 'OR' && Array.isArray(value)) {
      if (!value.some(subWhere => matchesWhere(row, subWhere))) return false;
      continue;
    }
    if (key === 'description' && value && typeof value === 'object') {
      const condition = value as { contains?: string; startsWith?: string };
      const description = (row.description || '').toLowerCase();
      if (condition.contains && !description.includes(condition.contains.toLowerCase())) return false;
      if (
        condition.startsWith &&
        !description.startsWith(condition.startsWith.toLowerCase())
      ) {
        return false;
      }
      continue;
    }
    if (value && typeof value === 'object' && 'in' in value) {
      if (!(value as { in: unknown[] }).in.includes((row as any)[key])) return false;
      continue;
    }
    if (value && typeof value === 'object' && 'notIn' in value) {
      if ((value as { notIn: unknown[] }).notIn.includes((row as any)[key])) return false;
      continue;
    }
    if ((row as any)[key] !== value) return false;
  }
  return true;
};

const createFakePrisma = (seed: FakeRow[]) => {
  const store: FakeRow[] = seed.map(row => ({ ...row }));
  let sequence = 0;
  const invoiceCounterStore = new Map<string, number>();

  const tx = {
    invoiceCounter: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const current = invoiceCounterStore.get(where.period) ?? 0;
        const nextValue = current + 1;
        invoiceCounterStore.set(where.period, nextValue);
        return { period: where.period, value: nextValue };
      }),
    },
    feeTransaction: {
      findMany: vi.fn(async ({ where, orderBy }: any = {}) => {
        let rows = store.filter(row => matchesWhere(row, where));
        if (orderBy?.createdAt === 'asc') {
          rows = [...rows].sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
          );
        }
        return rows.map(row => ({ ...row }));
      }),
      create: vi.fn(async ({ data }: any) => {
        sequence += 1;
        const created: FakeRow = {
          id: `tx-${sequence}`,
          studentId: data.studentId,
          transactionType: data.transactionType,
          amount: data.amount,
          description: data.description ?? null,
          status: data.status,
          paymentMode: data.paymentMode ?? null,
          paidDate: data.paidDate ?? null,
          dueDate: data.dueDate ?? null,
          deletedAt: data.deletedAt ?? null,
          createdAt: new Date(Date.now() + sequence),
          updatedAt: new Date(Date.now() + sequence),
        };
        store.push(created);
        return { ...created };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const index = store.findIndex(row => row.id === where.id);
        if (index === -1) throw new Error('Row not found');
        store[index] = { ...store[index], ...data };
        return { ...store[index] };
      }),
    },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray | string[], ...values: any[]) => {
      const period = values[0];
      const current = invoiceCounterStore.get(period) ?? 0;
      const nextValue = current + 1;
      invoiceCounterStore.set(period, nextValue);
      return [{ value: nextValue }];
    }),
  };

  const prisma = {
    $transaction: vi.fn(async (callback: any) => callback(tx)),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray | string[], ...values: any[]) => {
      const period = values[0];
      const current = invoiceCounterStore.get(period) ?? 0;
      const nextValue = current + 1;
      invoiceCounterStore.set(period, nextValue);
      return [{ value: nextValue }];
    }),
  } as any;

  return { prisma, store, tx };
};

const makeRow = (overrides: Partial<FakeRow> & Pick<FakeRow, 'id' | 'amount'>): FakeRow => ({
  studentId: 'student-1',
  transactionType: 'RENT',
  description: 'Outstanding Rent for Jan 2026',
  status: 'PENDING',
  deletedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

/**
 * User scenario:
 *   ₹5,000 historical outstanding (₹3,000 rent + ₹2,000 EB)
 *   ₹2,000 partial payment
 *   => remaining ₹3,000, original invoices unchanged, one payment record.
 */
const buildScenario = () => [
  makeRow({
    id: 'invoice-rent',
    amount: 3000,
    description: 'Outstanding Rent for Jan 2026',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  }),
  makeRow({
    id: 'invoice-eb',
    amount: 2000,
    transactionType: 'EB_BILL',
    description: 'Outstanding EB Bill for Jan 2026',
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
  }),
  makeRow({
    id: 'unrelated-paid-rent',
    amount: 25000,
    description: 'Month 1 Room Rent',
    status: 'COMPLETED',
    paymentMode: 'UPI',
    paidDate: new Date('2026-02-01T00:00:00.000Z'),
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
  }),
];

describe('FeesService - outstanding payment ledger', () => {
  let service: FeesService;
  let store: FakeRow[];

  beforeEach(() => {
    const fake = createFakePrisma(buildScenario());
    store = fake.store;
    service = new FeesService(fake.prisma);
  });

  describe('FeesService - date-based fine preview', () => {
    const dateInput = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    const makeService = (dueDate: Date) => {
      const prisma = {
        student: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'student-1',
            college: {
              dueDate,
              fineMaster: { rentFine: 25, messFine: 10, ebFine: 5 },
            },
            transactions: [{ transactionType: 'RENT', status: 'PENDING' }],
          }),
        },
        feeTransaction: {
          findMany: vi.fn().mockResolvedValue([]),
        },
      };
      return new FeesService(prisma as any);
    };

    it('does not count the due date itself as an overdue day', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dueDate = new Date(today);
      dueDate.setDate(dueDate.getDate() - 9);
      const service = makeService(dueDate);

      const quote = await service.previewFine('student-1', dateInput(today));

      expect(quote.daysOverdue).toBe(9);
      expect(quote.dailyFine).toBe(25);
      expect(quote.amount).toBe(225);
      expect(quote.currentAmount).toBe(225);
    });

    it('charges no fine on the due date', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const service = makeService(today);

      const quote = await service.previewFine('student-1', dateInput(today));

      expect(quote.daysOverdue).toBe(0);
      expect(quote.amount).toBe(0);
    });

    it('does not calculate a fine for a selected date before the due date', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dueDate = new Date(today);
      dueDate.setDate(dueDate.getDate() - 9);
      const beforeDueDate = new Date(dueDate);
      beforeDueDate.setDate(beforeDueDate.getDate() - 1);
      const service = makeService(dueDate);

      const quote = await service.previewFine('student-1', dateInput(beforeDueDate));

      expect(quote.daysOverdue).toBe(0);
      expect(quote.amount).toBe(0);
    });

    it('uses the college Fine Master due date for every fee type', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const collegeDueDate = new Date(today);
      collegeDueDate.setDate(collegeDueDate.getDate() - 4);
      const legacyFeeDueDate = new Date(today);
      legacyFeeDueDate.setDate(legacyFeeDueDate.getDate() - 12);

      const prisma = {
        student: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'student-1',
            college: {
              dueDate: collegeDueDate,
              fineMaster: { rentFine: 25, messFine: 0, ebFine: 5 },
            },
            transactions: [
              { transactionType: 'RENT', status: 'PENDING', dueDate: legacyFeeDueDate },
              { transactionType: 'EB_BILL', status: 'PENDING', dueDate: legacyFeeDueDate },
            ],
          }),
        },
        feeTransaction: { findMany: vi.fn().mockResolvedValue([]) },
      };

      const quote = await new FeesService(prisma as any).previewFine(
        'student-1',
        dateInput(today),
      );

      expect(quote.fines.find((item) => item.key === 'rent')?.daysOverdue).toBe(4);
      expect(quote.fines.find((item) => item.key === 'eb')?.daysOverdue).toBe(4);
      expect(quote.amount).toBe(120);
    });

    it('calculates continuous 1x daily fine without doubling even past 30 days overdue', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dueDate = new Date(today);
      dueDate.setDate(dueDate.getDate() - 35);
      const service = makeService(dueDate);

      const quote = await service.previewFine('student-1', dateInput(today));

      expect(quote.daysOverdue).toBe(35);
      expect(quote.isDoubled).toBe(false);
      // 35 days @ 25 = 875 (never doubled)
      expect(quote.amount).toBe(875);
      const rentEntry = quote.fines.find((item) => item.key === 'rent');
      expect(rentEntry?.regularDays).toBe(35);
      expect(rentEntry?.doubledDays).toBe(0);
      expect(rentEntry?.isDoubled).toBe(false);
      expect(rentEntry?.effectiveRate).toBe(25);
    });

    it('calculates separate monthly fines continuously at 1x rate (Nov due Dec 5 + Dec due Jan 5)', async () => {
      const asOfJan10 = new Date(2027, 0, 10);
      asOfJan10.setHours(0, 0, 0, 0);

      const prisma = {
        student: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'student-1',
            college: {
              dueDate: new Date('2000-01-05T00:00:00.000Z'),
              billingCycle: 'POSTPAID',
              fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 },
            },
            transactions: [
              { id: 'f-nov', transactionType: 'RENT', status: 'PENDING', billingMonth: '2026-11', amount: 5000, createdAt: new Date(2026, 11, 1) },
              { id: 'f-dec', transactionType: 'RENT', status: 'PENDING', billingMonth: '2026-12', amount: 5000, createdAt: new Date(2027, 0, 1) },
            ],
          }),
        },
        feeTransaction: { findMany: vi.fn().mockResolvedValue([]) },
      };

      const service = new FeesService(prisma as any);
      vi.useFakeTimers();
      vi.setSystemTime(asOfJan10);
      try {
        const quote = await service.previewFine('student-1', '2027-01-10');

        expect(quote.isDoubled).toBe(false);
        const rentFine = quote.fines.find((item) => item.key === 'rent');
        expect(rentFine?.effectiveRate).toBe(50);
        expect(rentFine?.isDoubled).toBe(false);
        // Nov 2026 (due Dec 5 -> Jan 10 = 36 days @ 50 = 1800)
        // Dec 2026 (due Jan 5 -> Jan 10 = 5 days @ 50 = 250)
        expect(rentFine?.months).toHaveLength(2);
        expect(rentFine?.months[0]).toMatchObject({
          billingMonth: '2026-11',
          monthLabel: 'Nov 2026',
          dueDate: '2026-12-05',
          daysOverdue: 36,
          amount: 1800,
        });
        expect(rentFine?.months[1]).toMatchObject({
          billingMonth: '2026-12',
          monthLabel: 'Dec 2026',
          dueDate: '2027-01-05',
          daysOverdue: 5,
          amount: 250,
        });
        expect(rentFine?.amount).toBe(2050);
        expect(quote.amount).toBe(2050);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not charge rent fine on a pending ADVANCE security deposit', async () => {
      const asOf = new Date(2026, 11, 3);
      asOf.setHours(0, 0, 0, 0);

      const prisma = {
        student: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'student-1',
            college: {
              dueDate: new Date('2000-01-05T00:00:00.000Z'),
              billingCycle: 'PREPAID',
              fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 },
            },
            transactions: [
              {
                id: 'advance-1',
                transactionType: 'ADVANCE',
                status: 'PENDING',
                amount: 10000,
                description: 'Security Deposit (Imported)',
                createdAt: new Date('2026-10-02T11:32:44.594Z'),
              },
            ],
          }),
        },
        feeTransaction: { findMany: vi.fn().mockResolvedValue([]) },
      };

      const service = new FeesService(prisma as any);
      vi.useFakeTimers();
      vi.setSystemTime(asOf);
      try {
        const quote = await service.previewFine('student-1', '2026-12-03');

        expect(quote.amount).toBe(0);
        expect(quote.fines.find((item) => item.key === 'rent')).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not invent a retroactive fine on an imported completed rent row', async () => {
      const asOf = new Date(2026, 11, 3);
      asOf.setHours(0, 0, 0, 0);

      const prisma = {
        student: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'student-1',
            college: {
              dueDate: new Date('2000-01-05T00:00:00.000Z'),
              billingCycle: 'PREPAID',
              fineMaster: { rentFine: 50, messFine: 0, ebFine: 10 },
            },
            transactions: [
              {
                id: 'imported-rent',
                transactionType: 'RENT',
                status: 'COMPLETED',
                amount: 4500,
                description: 'Month 1 Room Rent (Imported)',
                billingMonth: null,
                dueDate: null,
                paidDate: new Date('2026-10-31T08:33:10.244Z'),
                createdAt: new Date('2026-10-02T07:52:13.283Z'),
              },
            ],
          }),
        },
        feeTransaction: { findMany: vi.fn().mockResolvedValue([]) },
      };

      const service = new FeesService(prisma as any);
      vi.useFakeTimers();
      vi.setSystemTime(asOf);
      try {
        const quote = await service.previewFine('student-1', '2026-12-03');

        expect(quote.amount).toBe(0);
        expect(quote.fines.find((item) => item.key === 'rent')).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('FeesService - fee trash', () => {
    it('moves selected active fee transactions into the trash', async () => {
      const tx = {
        feeTransaction: {
          findMany: vi.fn().mockResolvedValue([{ id: 'fee-1' }]),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      };
      const prisma = {
        $transaction: vi.fn(async (callback: any) => callback(tx)),
      };
      const service = new FeesService(prisma as any);

      await expect(service.moveToTrash(['fee-1'], 'developer-1')).resolves.toEqual({ moved: 1 });
      expect(tx.feeTransaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['fee-1'] }, deletedAt: null },
        data: expect.objectContaining({ deletedBy: 'developer-1', deletedAt: expect.any(Date) }),
      });
    });

    it('restores trashed fee transactions as one group', async () => {
      const tx = {
        feeTransaction: {
          findMany: vi.fn().mockResolvedValue([{ id: 'fee-1' }, { id: 'fee-2' }]),
          updateMany: vi.fn().mockResolvedValue({ count: 2 }),
        },
      };
      const prisma = {
        $transaction: vi.fn(async (callback: any) => callback(tx)),
      };
      const service = new FeesService(prisma as any);

      await expect(service.restoreFromTrash(['fee-1', 'fee-2'])).resolves.toEqual({ restored: 2 });
      expect(tx.feeTransaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['fee-1', 'fee-2'] }, deletedAt: { not: null } },
        data: { deletedAt: null, deletedBy: null },
      });
    });
  });

  it('creates one payment record and reduces ₹5,000 to ₹3,000 without touching invoices', async () => {
    const result: any = await service.payOutstanding({
      studentId: 'student-1',
      amount: 2000,
      paymentMode: 'UPI',
      referenceNumber: 'UPI-123',
      requestId: 'req-partial-1',
    });

    expect(result.duplicate).toBe(false);
    expect(result.originalOutstanding).toBe(5000);
    expect(result.previouslyPaid).toBe(0);
    expect(result.remainingOutstanding).toBe(3000);
    expect(result.payments).toHaveLength(1);

    const payment = result.payments[0];
    expect(payment.transactionType).toBe('OUTSTANDING_PAYMENT');
    expect(payment.status).toBe('COMPLETED');
    expect(payment.amount).toBe(2000);
    expect(payment.description).toContain('UPI-123');

    // Original outstanding invoices keep their amounts and remain the source
    // of the original outstanding total.
    const rentInvoice = store.find(row => row.id === 'invoice-rent')!;
    const ebInvoice = store.find(row => row.id === 'invoice-eb')!;
    expect(rentInvoice.amount).toBe(3000);
    expect(rentInvoice.status).toBe('PENDING');
    expect(ebInvoice.amount).toBe(2000);
    expect(ebInvoice.status).toBe('PENDING');

    // Unrelated paid invoice is completely unchanged.
    const paidInvoice = store.find(row => row.id === 'unrelated-paid-rent')!;
    expect(paidInvoice.amount).toBe(25000);
    expect(paidInvoice.status).toBe('COMPLETED');
    expect(paidInvoice.paymentMode).toBe('UPI');

    // Allocation is oldest-first and only applied once.
    const rentAllocation = result.allocations.find(
      (allocation: any) => allocation.invoiceId === 'invoice-rent',
    );
    expect(rentAllocation).toMatchObject({
      originalAmount: 3000,
      paidAmount: 2000,
      appliedAmount: 2000,
      remainingAmount: 1000,
    });
    expect(
      result.allocations.find((allocation: any) => allocation.invoiceId === 'invoice-eb'),
    ).toMatchObject({ originalAmount: 2000, paidAmount: 0, remainingAmount: 2000 });

    expect(store.filter(row => row.transactionType === 'OUTSTANDING_PAYMENT')).toHaveLength(1);
  });

  it('is idempotent when the same requestId is retried', async () => {
    await service.payOutstanding({
      studentId: 'student-1',
      amount: 2000,
      paymentMode: 'UPI',
      requestId: 'req-idempotent',
    });

    const retry: any = await service.payOutstanding({
      studentId: 'student-1',
      amount: 2000,
      paymentMode: 'UPI',
      requestId: 'req-idempotent',
    });

    expect(retry.duplicate).toBe(true);
    expect(retry.amount).toBe(2000);
    expect(retry.remainingOutstanding).toBe(3000);
    expect(retry.payments).toHaveLength(1);
    expect(store.filter(row => row.transactionType === 'OUTSTANDING_PAYMENT')).toHaveLength(1);
  });

  it('rejects a payment larger than the remaining outstanding balance', async () => {
    await expect(
      service.payOutstanding({
        studentId: 'student-1',
        amount: 5001,
        paymentMode: 'CASH',
        requestId: 'req-overpay',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(store.filter(row => row.transactionType === 'OUTSTANDING_PAYMENT')).toHaveLength(0);
  });

  it('records each partial payment separately and reaches ₹0 without editing invoices', async () => {
    await service.payOutstanding({
      studentId: 'student-1',
      amount: 2000,
      paymentMode: 'UPI',
      requestId: 'req-a',
    });

    const second: any = await service.payOutstanding({
      studentId: 'student-1',
      amount: 3000,
      paymentMode: 'CASH',
      requestId: 'req-b',
    });

    expect(second.previouslyPaid).toBe(2000);
    expect(second.remainingOutstanding).toBe(0);
    expect(second.payments).toHaveLength(1);
    expect(store.filter(row => row.transactionType === 'OUTSTANDING_PAYMENT')).toHaveLength(2);

    expect(store.find(row => row.id === 'invoice-rent')!.amount).toBe(3000);
    expect(store.find(row => row.id === 'invoice-eb')!.amount).toBe(2000);

    // A third payment must be rejected because nothing is left.
    await expect(
      service.payOutstanding({
        studentId: 'student-1',
        amount: 100,
        paymentMode: 'UPI',
        requestId: 'req-c',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allocates unique invoice numbers for each payment in the same month', async () => {
    const counterStore = new Map<string, number>();
    const client = {
      $queryRaw: vi.fn(async () => {
        const period = '2026-10';
        const nextValue = (counterStore.get(period) ?? 0) + 1;
        counterStore.set(period, nextValue);
        return [{ value: nextValue }];
      }),
      invoiceCounter: {
        upsert: vi.fn(async ({ where }: any) => {
          const period = where.period;
          const nextValue = (counterStore.get(period) ?? 0) + 1;
          counterStore.set(period, nextValue);
          return { value: nextValue };
        }),
      },
    };

    const nextNumbers = await Promise.all(
      [new Date('2026-10-01'), new Date('2026-10-02'), new Date('2026-10-03')].map(
        date => (service as any).allocateInvoiceNumber(client, date),
      ),
    );

    expect(nextNumbers).toEqual([
      'INV-2026-001',
      'INV-2026-002',
      'INV-2026-003',
    ]);
  });

  it('keeps 4-digit serial invoice numbers (sequence past 999) stable', async () => {
    const row: any = makeRow({
      id: 'receipt-1860',
      amount: 6500,
      status: 'COMPLETED',
      transactionType: 'RENT',
      paidDate: new Date('2026-12-02T12:55:23.769Z'),
    });
    row.studentId = 'student-dharshana';
    row.invoiceNumber = 'INV-2026-1860';

    const prisma = {
      invoiceCounter: {
        findUnique: vi.fn().mockResolvedValue({ period: 'INVOICE_SEQUENCE', value: 1930 }),
        upsert: vi.fn(),
      },
      feeTransaction: {
        updateMany: vi.fn(),
      },
    };
    const invoiceService = new FeesService(prisma as any);

    await (invoiceService as any).ensureInvoiceNumbers([row]);

    expect((invoiceService as any).isSequentialInvoiceNumber('INV-2026-1860')).toBe(true);
    expect((invoiceService as any).isSequentialInvoiceNumber('INV-2026-001')).toBe(true);
    expect((invoiceService as any).isSequentialInvoiceNumber('INV-2026-10-001')).toBe(false);
    expect(prisma.feeTransaction.updateMany).not.toHaveBeenCalled();
    expect(row.invoiceNumber).toBe('INV-2026-1860');
  });

  it('does not count or accept outstanding mess-fee invoices for payment', async () => {
    const messInvoice = makeRow({
      id: 'invoice-mess',
      amount: 2000,
      transactionType: 'MESS',
      description: 'Outstanding Mess Fee for Jan 2026',
    });
    const fake = createFakePrisma([messInvoice]);
    const messOnlyService = new FeesService(fake.prisma);

    await expect(
      messOnlyService.payOutstanding({
        studentId: 'student-1',
        amount: 100,
        paymentMode: 'UPI',
        requestId: 'req-mess-only',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(fake.store).toContainEqual(messInvoice);
    expect(fake.store.filter(row => row.transactionType === 'OUTSTANDING_PAYMENT')).toHaveLength(0);
  });

  it('records an idempotent FineWaiver when admin trashes a Fine and removes it on restore', async () => {
    const fineRow = makeRow({
      id: 'fine-eb-1',
      studentId: 'stu-1',
      transactionType: 'FINE',
      status: 'PENDING',
      amount: 40,
      billingMonth: '2026-12',
      description: 'Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day)',
    });
    const waivers = new Map<string, any>();
    const tx = {
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([fineRow]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(0),
      },
      fineWaiver: {
        upsert: vi.fn().mockImplementation(async ({ where, create, update }: any) => {
          const k = `${where.studentId_billingMonth_feeType.studentId}:${where.studentId_billingMonth_feeType.billingMonth}:${where.studentId_billingMonth_feeType.feeType}`;
          const next = waivers.has(k) ? { ...waivers.get(k), ...update } : { ...create };
          waivers.set(k, next);
          return next;
        }),
        deleteMany: vi.fn().mockImplementation(async ({ where }: any) => {
          const k = `${where.studentId}:${where.billingMonth}:${where.feeType}`;
          waivers.delete(k);
          return { count: 1 };
        }),
      },
    };
    const prisma: any = { $transaction: async (cb: any) => cb(tx) };
    const svc = new FeesService(prisma);

    await svc.moveToTrash(['fine-eb-1'], 'admin-user-1');
    expect(waivers.get('stu-1:2026-12:eb')).toMatchObject({
      studentId: 'stu-1',
      billingMonth: '2026-12',
      feeType: 'eb',
      reason: 'ADMIN_DELETED_FINE:admin-user-1',
    });

    await svc.restoreFromTrash(['fine-eb-1']);
    expect(waivers.has('stu-1:2026-12:eb')).toBe(false);
  });

  it('trashes orphaned pending Rent fine immediately when admin trashes the last pending Rent row', async () => {
    const rentRow = makeRow({
      id: 'rent-dec-1',
      studentId: 'stu-1',
      transactionType: 'RENT',
      status: 'PENDING',
      amount: 7500,
      billingMonth: '2026-12',
      description: 'Room Rent for December 2026',
    });
    const updateCalls: any[] = [];
    const tx = {
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([rentRow]),
        updateMany: vi.fn().mockImplementation(async (args: any) => {
          updateCalls.push(args);
          return { count: 1 };
        }),
        count: vi.fn().mockResolvedValue(0),
      },
      fineWaiver: { upsert: vi.fn() },
    };
    const prisma: any = { $transaction: async (cb: any) => cb(tx) };
    const svc = new FeesService(prisma);

    await svc.moveToTrash(['rent-dec-1'], 'admin-user-1');
    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[1]).toMatchObject({
      where: {
        studentId: 'stu-1',
        transactionType: 'FINE',
        status: 'PENDING',
        deletedAt: null,
        billingMonth: '2026-12',
      },
      data: {
        deletedBy: 'PARENT_REMOVED:admin-user-1',
      },
    });
  });
});
