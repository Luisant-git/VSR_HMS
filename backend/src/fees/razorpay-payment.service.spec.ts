import { BadRequestException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeesService } from './fees.service';
import { RazorpayPaymentService } from './razorpay-payment.service';

describe('RazorpayPaymentService signature checks', () => {
  const previousKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const previousKeyId = process.env.RAZORPAY_KEY_ID;
  const previousWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const service = new RazorpayPaymentService({} as never, {} as FeesService);

  afterEach(() => {
    if (previousKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = previousKeySecret;
    if (previousKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = previousKeyId;
    if (previousWebhookSecret === undefined)
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousWebhookSecret;
  });

  it('rejects invalid checkout signatures before database access', async () => {
    process.env.RAZORPAY_KEY_SECRET = 'test-secret';

    await expect(
      service.verifyCheckout({
        razorpay_order_id: 'order_test',
        razorpay_payment_id: 'pay_test',
        razorpay_signature: 'invalid',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid webhook signatures before database access', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';

    await expect(
      service.handleWebhook(
        Buffer.from('{"event":"payment.captured"}'),
        'invalid',
        { event: 'payment.captured' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks a pending fee paid once after the captured-payment flow is invoked', async () => {
    const fee = {
      id: 'fee-1',
      studentId: 'student-1',
      transactionType: 'RENT',
      amount: 100,
      description: 'Room Rent for November 2026',
      status: 'PENDING',
    };
    const paidFee = {
      ...fee,
      amount: 100,
      status: 'COMPLETED',
      paymentMode: 'RAZORPAY',
      razorpayOrderId: 'order-1',
      razorpayPaymentId: 'pay-1',
      paymentStatus: 'captured',
      paymentMethod: 'upi',
    };
    const order = {
      id: 'checkout-1',
      studentId: 'student-1',
      orderId: 'order-1',
      status: 'CREATED',
      paymentId: null,
      feeItems: [{ feeId: 'fee-1', months: 1 }],
      outstandingAmountPaise: 0,
    };
    const tx = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue(order),
        update: vi
          .fn()
          .mockResolvedValue({ ...order, status: 'PAID', paymentId: 'pay-1' }),
      },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([fee]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue(paidFee),
      },
      student: { update: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );

    const result = await paymentService['applyCapturedPayment'](
      'order-1',
      'pay-1',
      'captured',
      'upi',
    );

    expect(result).toMatchObject({
      duplicate: false,
      orderId: 'order-1',
      paymentId: 'pay-1',
      payments: [paidFee],
    });
    expect(tx.feeTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'fee-1',
          status: 'PENDING',
        }),
        data: expect.objectContaining({
          status: 'COMPLETED',
          paymentMode: 'RAZORPAY',
          razorpayOrderId: 'order-1',
          razorpayPaymentId: 'pay-1',
          paymentStatus: 'captured',
          paymentMethod: 'upi',
        }),
      }),
    );
    expect(tx.razorpayOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PAID', paymentId: 'pay-1' }),
      }),
    );
  });

  it('returns the original transaction instead of applying a captured payment twice', async () => {
    const existingFee = {
      id: 'fee-1',
      status: 'COMPLETED',
      razorpayOrderId: 'order-1',
      razorpayPaymentId: 'pay-1',
    };
    const tx = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'checkout-1',
          orderId: 'order-1',
          status: 'PAID',
          paymentId: 'pay-1',
        }),
        update: vi.fn(),
      },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([existingFee]),
        updateMany: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );

    const result = await paymentService['applyCapturedPayment'](
      'order-1',
      'pay-1',
      'captured',
      'upi',
    );

    expect(result).toMatchObject({
      duplicate: true,
      orderId: 'order-1',
      paymentId: 'pay-1',
      payments: [existingFee],
    });
    expect(tx.feeTransaction.updateMany).not.toHaveBeenCalled();
    expect(tx.razorpayOrder.update).not.toHaveBeenCalled();
  });

  it('reconciles a captured UPI payment when the browser callback was missed', async () => {
    const order = {
      id: 'checkout-1',
      orderId: 'order-1',
      status: 'CREATED',
      paymentId: null,
      paymentStatus: null,
      paymentMethod: null,
    };
    const paidFee = {
      id: 'fee-1',
      status: 'COMPLETED',
      razorpayOrderId: 'order-1',
      razorpayPaymentId: 'pay-1',
    };
    const prisma = {
      razorpayOrder: { findUnique: vi.fn().mockResolvedValue(order) },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );
    const applyCapturedPayment = vi.fn().mockResolvedValue({
      duplicate: false,
      orderId: 'order-1',
      paymentId: 'pay-1',
      payments: [paidFee],
    });
    paymentService['fetchOrderPayments'] = vi.fn().mockResolvedValue({
      count: 1,
      items: [
        {
          id: 'pay-1',
          order_id: 'order-1',
          status: 'captured',
          captured: true,
          created_at: 1,
        },
      ],
    });
    paymentService['verifyProviderPayment'] = vi.fn().mockResolvedValue('upi');
    paymentService['applyCapturedPayment'] = applyCapturedPayment;

    await expect(paymentService.reconcileOrder('order-1')).resolves.toMatchObject({
      duplicate: false,
      paymentId: 'pay-1',
      payments: [paidFee],
    });
    expect(applyCapturedPayment).toHaveBeenCalledWith(
      'order-1',
      'pay-1',
      'captured',
      'upi',
    );
  });

  it('creates online orders with automatic capture enabled', async () => {
    const orderUpdate = vi.fn().mockResolvedValue({
      id: 'checkout-1',
      orderId: 'order-1',
      amountPaise: 10000,
      currency: 'INR',
    });
    const prisma = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: 'checkout-1',
          studentId: 'student-1',
          clientRequestId: 'request-1',
          amountPaise: 10000,
          feeItems: [{ feeId: 'fee-1', months: 1 }],
          outstandingAmountPaise: 0,
          status: 'CREATING',
        }),
        update: orderUpdate,
      },
      student: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'student-1',
          name: 'Student',
          mobileNo: '9876543210',
          emailId: 'student@example.com',
        }),
      },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'fee-1',
            studentId: 'student-1',
            status: 'PENDING',
            transactionType: 'RENT',
            amount: 100,
            description: 'November rent',
          },
        ]),
      },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );
    process.env.RAZORPAY_KEY_ID = 'rzp_test_id';
    process.env.RAZORPAY_KEY_SECRET = 'test-secret';
    const createGatewayOrder = vi.fn().mockResolvedValue({
      id: 'order-1',
      amount: 10000,
      currency: 'INR',
    });
    paymentService['createGatewayOrder'] = createGatewayOrder;

    await expect(
      paymentService.createOrder({
        studentId: 'student-1',
        feeItems: [{ feeId: 'fee-1', months: 1 }],
        outstandingAmount: 0,
        requestId: 'request-1',
      }),
    ).resolves.toMatchObject({ orderId: 'order-1', amount: 10000 });

    expect(createGatewayOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 10000,
        currency: 'INR',
        payment: expect.objectContaining({
          capture: 'automatic',
          capture_options: expect.objectContaining({
            automatic_expiry_period: 12,
            refund_speed: 'normal',
          }),
        }),
        receipt: 'checkout-1',
        notes: { checkout_id: 'checkout-1', student_id: 'student-1' },
      }),
    );
    expect(orderUpdate).toHaveBeenCalled();
  });

  it('keeps fees unpaid when Razorpay has no captured payment for the order', async () => {
    const prisma = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'checkout-1',
          orderId: 'order-1',
          status: 'CREATED',
          paymentId: null,
          paymentStatus: null,
        }),
      },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );
    paymentService['fetchOrderPayments'] = vi.fn().mockResolvedValue({
      count: 0,
      items: [],
    });

    await expect(paymentService.reconcileOrder('order-1')).resolves.toMatchObject({
      status: 'CREATED',
      paymentStatus: 'pending',
      attemptCount: 0,
      payments: [],
    });
  });

  it('releases a created Razorpay attempt after two minutes without marking fees paid', async () => {
    const prisma = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'checkout-1',
          orderId: 'order-1',
          status: 'CREATED',
          paymentId: null,
          paymentStatus: null,
        }),
      },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );
    paymentService['fetchOrderPayments'] = vi.fn().mockResolvedValue({
      count: 1,
      items: [
        {
          id: 'pay-created',
          order_id: 'order-1',
          status: 'created',
          captured: false,
          created_at: Math.floor((Date.now() - 2 * 60 * 1000 - 1000) / 1000),
        },
      ],
    });
    await expect(paymentService.reconcileOrder('order-1')).resolves.toMatchObject({
      status: 'CREATED',
      paymentStatus: 'abandoned',
      attemptCount: 1,
      payments: [],
    });
  });

  it('reports an applied captured payment alongside a separate pending order', async () => {
    const prisma = {
      razorpayOrder: {
        findMany: vi.fn().mockResolvedValue([
          { orderId: 'order-pending' },
          { orderId: 'order-captured' },
        ]),
      },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
    );
    paymentService['reconcileOrder'] = vi
      .fn()
      .mockResolvedValueOnce({
        duplicate: false,
        orderId: 'order-pending',
        paymentId: null,
        status: 'CREATED',
        paymentStatus: 'authorized',
        payments: [],
      })
      .mockResolvedValueOnce({
        duplicate: false,
        orderId: 'order-captured',
        paymentId: 'pay-captured',
        payments: [{ id: 'fee-1', status: 'COMPLETED' }],
      });

    await expect(
      paymentService.reconcileStudentOrders('student-1'),
    ).resolves.toEqual({
      paymentApplied: true,
      pendingOrderId: 'order-pending',
      refundRequired: false,
    });
  });

  it('reconciles pending CREATED orders and respects cooldown unless forced', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_id';
    process.env.RAZORPAY_KEY_SECRET = 'test-secret';

    const prisma = {
      razorpayOrder: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ orderId: 'order-1' }, { orderId: 'order-2' }]),
      },
    };
    const paymentService = new RazorpayPaymentService(
      prisma as never,
      {} as FeesService,
      {} as never,
    );
    paymentService.reconcileOrder = vi
      .fn()
      .mockResolvedValueOnce({
        duplicate: false,
        orderId: 'order-1',
        paymentId: 'pay-1',
        payments: [{ id: 'fee-1', status: 'COMPLETED' }],
      })
      .mockRejectedValueOnce(new Error('temporary gateway error'));

    const first = await paymentService.reconcilePendingOrders(false);
    expect(first).toEqual({
      skipped: false,
      checked: 2,
      applied: 1,
      refundRequired: 0,
      failed: 1,
    });

    const throttled = await paymentService.reconcilePendingOrders(false);
    expect(throttled).toMatchObject({ skipped: true, reason: 'cooldown' });

    paymentService.reconcileOrder = vi.fn().mockResolvedValue({
      duplicate: false,
      orderId: 'order-1',
      paymentId: null,
      status: 'CREATED',
      paymentStatus: 'abandoned',
      payments: [],
    });
    const forced = await paymentService.reconcilePendingOrders(true);
    expect(forced).toMatchObject({ skipped: false, checked: 2, applied: 0 });
  });

  it('processes order.paid webhooks through the same verified capture path', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';
    const payload = {
      event: 'order.paid',
      payload: {
        payment: {
          entity: {
            id: 'pay-order-paid',
            order_id: 'order-paid-1',
          },
        },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const signature = createHmac('sha256', 'test-webhook-secret')
      .update(rawBody)
      .digest('hex');

    const paymentService = new RazorpayPaymentService(
      {} as never,
      {} as FeesService,
      {} as never,
    );
    const verifyProviderPayment = vi.fn().mockResolvedValue('upi');
    const applyCapturedPayment = vi.fn().mockResolvedValue({
      duplicate: false,
      orderId: 'order-paid-1',
      paymentId: 'pay-order-paid',
      payments: [],
    });
    paymentService['verifyProviderPayment'] = verifyProviderPayment;
    paymentService['applyCapturedPayment'] = applyCapturedPayment;

    await expect(
      paymentService.handleWebhook(rawBody, signature, payload),
    ).resolves.toEqual({ received: true });
    expect(verifyProviderPayment).toHaveBeenCalledWith(
      'order-paid-1',
      'pay-order-paid',
    );
    expect(applyCapturedPayment).toHaveBeenCalledWith(
      'order-paid-1',
      'pay-order-paid',
      'captured',
      'upi',
    );
  });

  it('creates a COMPLETED FINE transaction when __LIVE_FINE__eb is captured online', async () => {
    const ebFee = {
      id: 'eb-1',
      studentId: 'student-1',
      transactionType: 'EB_BILL',
      amount: 168,
      description: 'EB Bill for 2026-11',
      status: 'PENDING',
    };
    const createdFine = {
      id: 'fine-live-1',
      studentId: 'student-1',
      transactionType: 'FINE',
      amount: 50,
      billingMonth: '2026-12',
      status: 'COMPLETED',
    };
    const paidEb = { ...ebFee, status: 'COMPLETED' };
    const order = {
      id: 'checkout-live-1',
      studentId: 'student-1',
      orderId: 'order-live-1',
      status: 'CREATED',
      paymentId: null,
      feeItems: [
        { feeId: 'eb-1', months: 1 },
        { feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' },
      ],
      outstandingAmountPaise: 0,
    };
    const tx = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue(order),
        update: vi.fn().mockResolvedValue({ ...order, status: 'PAID', paymentId: 'pay-live-1' }),
      },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([ebFee]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue(paidEb),
        create: vi.fn().mockResolvedValue(createdFine),
      },
      student: { update: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const feesService = {
      previewFine: vi.fn().mockResolvedValue({
        fines: [
          {
            key: 'eb',
            label: 'EB',
            amount: 50,
            daysOverdue: 5,
            rate: 10,
            months: [{ billingMonth: '2026-12', monthLabel: 'Dec 2026' }],
          },
        ],
      }),
    } as unknown as FeesService;

    const paymentService = new RazorpayPaymentService(prisma as never, feesService);
    const result = await paymentService['applyCapturedPayment'](
      'order-live-1',
      'pay-live-1',
      'captured',
      'upi',
    );

    expect(result).toMatchObject({
      duplicate: false,
      payments: [paidEb, createdFine],
    });
    expect(tx.feeTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentId: 'student-1',
          transactionType: 'FINE',
          amount: 50,
          status: 'COMPLETED',
          billingMonth: '2026-12',
          paymentMode: 'RAZORPAY',
        }),
      }),
    );
  });

  it('validates and includes both __LIVE_FINE__rent and __LIVE_FINE__eb in createOrder (Scenario 1)', async () => {
    const rentFee = {
      id: 'rent-1',
      studentId: 'student-1',
      transactionType: 'RENT',
      amount: 6000,
      description: 'Room Rent for November 2026',
      status: 'PENDING',
    };
    const ebFee = {
      id: 'eb-1',
      studentId: 'student-1',
      transactionType: 'EB_BILL',
      amount: 192,
      description: 'EB Bill for 2026-11',
      status: 'PENDING',
    };
    const prisma = {
      razorpayOrder: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'ord-row-1', ...data })),
        update: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'ord-row-1', ...data })),
      },
      student: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'student-1',
          name: 'Test Student',
          mobileNo: '9999999999',
          emailId: null,
          rent: 6000,
          advanceRentBalance: 0,
          room: { rent: 6000 },
        }),
      },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([rentFee, ebFee]),
      },
    };
    const feesService = {
      previewFine: vi.fn().mockResolvedValue({
        fines: [
          { key: 'rent', label: 'Rent', amount: 500, daysOverdue: 10, rate: 50 },
          { key: 'eb', label: 'EB', amount: 100, daysOverdue: 10, rate: 10 },
        ],
      }),
    } as unknown as FeesService;

    const paymentService = new RazorpayPaymentService(prisma as never, feesService);
    paymentService['createGatewayOrder'] = vi.fn().mockResolvedValue({
      id: 'order_rzp_1',
      amount: 679200,
      currency: 'INR',
    });

    const res = await paymentService.createOrder({
      studentId: 'student-1',
      feeItems: [
        { feeId: 'rent-1', months: 1 },
        { feeId: '__LIVE_FINE__rent', months: 1, billingMonth: '2026-11' },
        { feeId: 'eb-1', months: 1 },
        { feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' },
      ],
      outstandingAmount: 0,
      requestId: 'req-live-both-1',
    });

    expect(res.amount).toBe(679200); // (6000 + 500 + 192 + 100) * 100
    expect(feesService.previewFine).toHaveBeenCalledTimes(2);
  });

  it('rejects __LIVE_FINE__ in createOrder when backend previewFine returns 0 (waiver/discount/zero fee - Scenarios 5, 6, 7)', async () => {
    const ebFee = {
      id: 'eb-1',
      studentId: 'student-1',
      transactionType: 'EB_BILL',
      amount: 168,
      description: 'EB Bill for 2026-11',
      status: 'PENDING',
    };
    const prisma = {
      razorpayOrder: { findUnique: vi.fn().mockResolvedValue(null) },
      student: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'student-1',
          name: 'Test Student',
          mobileNo: '9999999999',
          rent: 5000,
          advanceRentBalance: 0,
          room: { rent: 5000 },
        }),
      },
      feeTransaction: { findMany: vi.fn().mockResolvedValue([ebFee]) },
    };
    const feesService = {
      previewFine: vi.fn().mockResolvedValue({
        fines: [{ key: 'eb', label: 'EB', amount: 0, daysOverdue: 0, rate: 10 }],
      }),
    } as unknown as FeesService;

    const paymentService = new RazorpayPaymentService(prisma as never, feesService);
    await expect(
      paymentService.createOrder({
        studentId: 'student-1',
        feeItems: [
          { feeId: 'eb-1', months: 1 },
          { feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' },
        ],
        outstandingAmount: 0,
        requestId: 'req-live-waived-1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not create duplicate FINE on duplicate callback after __LIVE_FINE__ capture (Scenario 8)', async () => {
    const orderPaid = {
      id: 'checkout-dup-1',
      studentId: 'student-1',
      orderId: 'order-dup-1',
      status: 'PAID',
      paymentId: 'pay-dup-1',
      feeItems: [{ feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' }],
      outstandingAmountPaise: 0,
    };
    const tx = {
      razorpayOrder: { findUnique: vi.fn().mockResolvedValue(orderPaid) },
      feeTransaction: {
        findMany: vi.fn().mockResolvedValue([{ id: 'fine-live-1', transactionType: 'FINE', amount: 50 }]),
        create: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((cb: any) => cb(tx)),
    };
    const paymentService = new RazorpayPaymentService(prisma as never, {} as FeesService);
    const result = await paymentService['applyCapturedPayment']('order-dup-1', 'pay-dup-1', 'captured', 'upi');

    expect(result).toMatchObject({ duplicate: true, orderId: 'order-dup-1' });
    expect(tx.feeTransaction.create).not.toHaveBeenCalled();
  });

  it('uses Asia/Kolkata business date between 00:00 and 05:29 IST in createOrder (Issue 1)', async () => {
    vi.useFakeTimers();
    // 2026-12-25 02:30 IST === 2026-12-24 21:00 UTC
    vi.setSystemTime(new Date('2026-12-24T21:00:00.000Z'));

    try {
      const ebFee = {
        id: 'eb-1',
        studentId: 'student-1',
        transactionType: 'EB_BILL',
        amount: 168,
        description: 'EB Bill for 2026-11',
        status: 'PENDING',
      };
      const prisma = {
        razorpayOrder: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'ord-ist-1', ...data })),
          update: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'ord-ist-1', ...data })),
        },
        student: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'student-1',
            name: 'Test Student',
            mobileNo: '9999999999',
            rent: 5000,
            advanceRentBalance: 0,
            room: { rent: 5000 },
          }),
        },
        feeTransaction: { findMany: vi.fn().mockResolvedValue([ebFee]) },
      };
      const feesService = {
        previewFine: vi.fn().mockResolvedValue({
          fines: [{ key: 'eb', label: 'EB', amount: 100, daysOverdue: 10, rate: 10 }],
        }),
      } as unknown as FeesService;

      const paymentService = new RazorpayPaymentService(prisma as never, feesService);
      paymentService['createGatewayOrder'] = vi.fn().mockResolvedValue({
        id: 'order_rzp_ist',
        amount: 26800,
        currency: 'INR',
      });

      await paymentService.createOrder({
        studentId: 'student-1',
        feeItems: [
          { feeId: 'eb-1', months: 1 },
          { feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' },
        ],
        outstandingAmount: 0,
        requestId: 'req-ist-boundary-1',
      });

      expect(feesService.previewFine).toHaveBeenCalledWith('student-1', '2026-12-25');
    } finally {
      vi.useRealTimers();
    }
  });

  it('records COMPLETED FINE using order.createdAt IST date when capture crosses midnight (Issue 2)', async () => {
    vi.useFakeTimers();
    // Capture happens on 2026-12-26 00:05 IST (2026-12-25 18:35 UTC)
    vi.setSystemTime(new Date('2026-12-25T18:35:00.000Z'));

    try {
      const orderCreatedAt = new Date('2026-12-25T18:25:00.000Z'); // 2026-12-25 23:55 IST
      const createdFine = {
        id: 'fine-midnight-1',
        studentId: 'student-1',
        transactionType: 'FINE',
        amount: 50,
        billingMonth: '2026-12',
        status: 'COMPLETED',
      };
      const order = {
        id: 'checkout-midnight-1',
        studentId: 'student-1',
        orderId: 'order-midnight-1',
        status: 'CREATED',
        paymentId: null,
        createdAt: orderCreatedAt,
        feeItems: [{ feeId: '__LIVE_FINE__eb', months: 1, billingMonth: '2026-12' }],
        outstandingAmountPaise: 0,
      };
      const tx = {
        razorpayOrder: {
          findUnique: vi.fn().mockResolvedValue(order),
          update: vi.fn().mockResolvedValue({ ...order, status: 'PAID', paymentId: 'pay-midnight-1' }),
        },
        feeTransaction: {
          findMany: vi.fn().mockResolvedValue([]),
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          create: vi.fn().mockResolvedValue(createdFine),
        },
        student: { update: vi.fn().mockResolvedValue({}) },
      };
      const prisma = {
        $transaction: vi.fn((cb: any) => cb(tx)),
      };
      const feesService = {
        previewFine: vi.fn().mockImplementation(async (_sid: string, asOfDate: string) => ({
          fines: [
            {
              key: 'eb',
              label: 'EB',
              amount: asOfDate === '2026-12-25' ? 50 : 60,
              daysOverdue: asOfDate === '2026-12-25' ? 5 : 6,
              rate: 10,
              months: [{ billingMonth: '2026-12', monthLabel: 'Dec 2026' }],
            },
          ],
        })),
      } as unknown as FeesService;

      const paymentService = new RazorpayPaymentService(prisma as never, feesService);
      await paymentService['applyCapturedPayment']('order-midnight-1', 'pay-midnight-1', 'captured', 'upi');

      expect(feesService.previewFine).toHaveBeenCalledWith('student-1', '2026-12-25');
      expect(tx.feeTransaction.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: 50,
            status: 'COMPLETED',
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
