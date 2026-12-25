import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Cron } from '@nestjs/schedule';
// @ts-ignore
import Razorpay = require('razorpay');
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma.service';
import { FeesService } from './fees.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { CreateRazorpayOrderDto } from './dto/create-razorpay-order.dto';
import { VerifyRazorpayPaymentDto } from './dto/verify-razorpay-payment.dto';

const PAYMENT_ATTEMPT_STALE_AFTER_MS = 2 * 60 * 1000;
const PENDING_RECONCILE_COOLDOWN_MS = 30 * 1000;
const PENDING_RECONCILE_MIN_AGE_MS = 20 * 1000;
const PENDING_RECONCILE_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000;

/** Format a Date as YYYY-MM-DD in Asia/Kolkata (IST) to match frontend business dates. */
const toIstYmd = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

type StoredFeeItem = { feeId: string; months: number; billingMonth?: string };
type GatewayOrderRequest = {
  amount: number;
  currency: 'INR';
  payment: {
    capture: 'automatic';
    capture_options: {
      automatic_expiry_period: number;
      manual_expiry_period: number;
      refund_speed: 'normal';
    };
  };
  receipt: string;
  notes: { checkout_id: string; student_id: string };
};

const roundMoney = (value: number) => Math.round(value * 100) / 100;

@Injectable()
export class RazorpayPaymentService {
  private readonly logger = new Logger(RazorpayPaymentService.name);
  private isReconcilingPending = false;
  private lastPendingReconcileAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly feesService: FeesService,
    private readonly whatsapp: WhatsappService,
  ) { }

  async findDeveloperLogs(filters: {
    status?: string;
    fromDate?: Date;
    toDate?: Date;
    studentSearch?: string;
    page: number;
    limit: number;
  }) {
    const timedOutBefore = new Date(Date.now() - PAYMENT_ATTEMPT_STALE_AFTER_MS);
    const where: Prisma.RazorpayOrderWhereInput = {};

    if (filters.fromDate || filters.toDate) {
      where.createdAt = {
        ...(filters.fromDate ? { gte: filters.fromDate } : {}),
        ...(filters.toDate ? { lt: filters.toDate } : {}),
      };
    }
    if (filters.studentSearch) {
      where.student = {
        is: {
          OR: [
            { name: { contains: filters.studentSearch, mode: 'insensitive' } },
            { regNo: { contains: filters.studentSearch, mode: 'insensitive' } },
            { mobileNo: { contains: filters.studentSearch, mode: 'insensitive' } },
            { emailId: { contains: filters.studentSearch, mode: 'insensitive' } },
          ],
        },
      };
    }

    switch (filters.status) {
      case 'CREATED':
        where.status = { in: ['CREATING', 'CREATED'] };
        where.AND = [{
          NOT: {
            status: 'CREATED',
            createdAt: { lt: timedOutBefore },
            OR: [
              { paymentStatus: null },
              { paymentStatus: { in: ['created', 'pending'] } },
            ],
          },
        }];
        break;
      case 'CAPTURED':
        where.OR = [{ status: 'PAID' }, { paymentStatus: 'captured' }];
        break;
      case 'REFUNDED':
        where.OR = [{ status: 'REFUNDED' }, { paymentStatus: 'refunded' }];
        break;
      case 'FAILED':
        where.OR = [
          { status: 'FAILED' },
          { paymentStatus: { in: ['failed', 'ORDER_CREATION_FAILED'] } },
        ];
        break;
      case 'TIMED_OUT':
        where.status = 'CREATED';
        where.createdAt = {
          ...(filters.fromDate ? { gte: filters.fromDate } : {}),
          lt: filters.toDate && filters.toDate < timedOutBefore
            ? filters.toDate
            : timedOutBefore,
        };
        where.OR = [
          { paymentStatus: null },
          { paymentStatus: { in: ['created', 'pending'] } },
        ];
        break;
      default:
        break;
    }

    const [total, orders] = await this.prisma.$transaction([
      this.prisma.razorpayOrder.count({ where }),
      this.prisma.razorpayOrder.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        include: {
          student: {
            select: {
              id: true,
              name: true,
              regNo: true,
              mobileNo: true,
              emailId: true,
              roomNo: true,
            },
          },
        },
      }),
    ]);

    return {
      items: orders.map((order) => {
        let status = order.status;
        if (order.status === 'PAID' || order.paymentStatus === 'captured') {
          status = 'CAPTURED';
        } else if (order.status === 'REFUNDED' || order.paymentStatus === 'refunded') {
          status = 'REFUNDED';
        } else if (
          order.status === 'FAILED' ||
          ['failed', 'ORDER_CREATION_FAILED'].includes(order.paymentStatus || '')
        ) {
          status = 'FAILED';
        } else if (
          order.status === 'CREATED' &&
          order.createdAt < timedOutBefore &&
          (!order.paymentStatus || ['created', 'pending'].includes(order.paymentStatus))
        ) {
          status = 'TIMED_OUT';
        } else if (order.status === 'CREATING' || order.status === 'CREATED') {
          status = 'CREATED';
        }

        return {
          id: order.id,
          createdAt: order.createdAt,
          amount: order.amountPaise / 100,
          currency: order.currency,
          status,
          paymentStatus: order.paymentStatus,
          orderId: order.orderId,
          paymentId: order.paymentId,
          paymentMethod: order.paymentMethod,
          student: order.student,
        };
      }),
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    };
  }

  async createOrder(dto: CreateRazorpayOrderDto) {
    const feeItems = this.normalizeFeeItems(dto.feeItems || []);
    const outstandingAmount = roundMoney(Number(dto.outstandingAmount || 0));
    if (feeItems.length === 0 && outstandingAmount <= 0) {
      throw new BadRequestException(
        'Select a fee or enter an outstanding amount.',
      );
    }

    const existing = await this.prisma.razorpayOrder.findUnique({
      where: { clientRequestId: dto.requestId },
    });
    if (existing) {
      const previousItems = this.readFeeItems(existing.feeItems);
      if (
        existing.studentId !== dto.studentId ||
        existing.outstandingAmountPaise !==
        Math.round(outstandingAmount * 100) ||
        JSON.stringify(previousItems) !== JSON.stringify(feeItems)
      ) {
        throw new ConflictException(
          'This payment request ID has already been used for different fee selections.',
        );
      }
      if (existing.status === 'CREATED' && existing.orderId) {
        return {
          keyId: this.getKeyId(),
          orderId: existing.orderId,
          amount: existing.amountPaise,
          currency: existing.currency,
          checkoutId: existing.id,
        };
      }
      if (existing.status === 'PAID') {
        throw new ConflictException(
          'This payment request has already been paid.',
        );
      }
      throw new ConflictException(
        'This payment request cannot be reused. Refresh the portal and try again.',
      );
    }

    const student = await this.prisma.student.findFirst({
      where: { id: dto.studentId, status: { not: 'Vacated' } },
      select: {
        id: true,
        name: true,
        mobileNo: true,
        emailId: true,
        rent: true,
        advanceRentBalance: true,
        room: { select: { rent: true } },
      },
    });
    if (!student) throw new NotFoundException('Active student was not found.');

    const selectedIds = feeItems
      .map((item) => item.feeId)
      .filter((id) => id !== '__UPCOMING_RENT__' && !id.startsWith('__LIVE_FINE__'));
    if (new Set(selectedIds).size !== selectedIds.length) {
      throw new BadRequestException('A fee cannot be selected more than once.');
    }

    const fees = selectedIds.length
      ? await this.prisma.feeTransaction.findMany({
        where: {
          id: { in: selectedIds },
          studentId: student.id,
          status: 'PENDING',
          deletedAt: null,
        },
      })
      : [];
    if (fees.length !== selectedIds.length) {
      throw new ConflictException(
        'One or more selected fees are no longer unpaid. Refresh the portal and try again.',
      );
    }

    const feeById = new Map(fees.map((fee) => [fee.id, fee]));
    let totalPaise = 0;
    for (const item of feeItems) {
      if (item.feeId === '__UPCOMING_RENT__') {
        const monthlyRent = Number(student.rent || student.room?.rent || 0);
        if (monthlyRent <= 0) {
          throw new BadRequestException('Monthly rent is not configured for this student.');
        }
        const grossPaise = Math.round(monthlyRent * 100) * item.months;
        const creditPaise = Math.min(
          Math.round(Number(student.advanceRentBalance || 0) * 100),
          grossPaise,
        );
        totalPaise += Math.max(0, grossPaise - creditPaise);
        continue;
      }
      if (item.feeId.startsWith('__LIVE_FINE__')) {
        const fineKey = item.feeId.replace('__LIVE_FINE__', '');
        const todayIstYmd = toIstYmd(new Date());
        const quote =
          typeof this.feesService?.previewFine === 'function'
            ? await this.feesService.previewFine(student.id, todayIstYmd)
            : null;
        const entry = Array.isArray((quote as any)?.fines)
          ? (quote as any).fines.find((f: any) => f.key === fineKey)
          : null;
        const fineAmt = Number(entry?.amount || 0);
        if (fineAmt <= 0) {
          throw new BadRequestException('Selected fine is no longer payable.');
        }
        totalPaise += Math.round(fineAmt * 100);
        continue;
      }
      const fee = feeById.get(item.feeId);
      if (
        !fee ||
        String(fee.transactionType).toUpperCase().startsWith('MESS') ||
        String(fee.transactionType).toUpperCase() === 'OUTSTANDING_PAYMENT' ||
        /^\s*outstanding\b/i.test(String(fee.description || ''))
      ) {
        throw new BadRequestException(
          'The selected fee is not payable online.',
        );
      }
      if (String(fee.transactionType).toUpperCase() === 'RENT' && item.months > 1) {
        const bmMatch = String(fee.billingMonth || '').match(/^(\d{4})-(\d{1,2})$/);
        if (bmMatch) {
          const sy = Number(bmMatch[1]);
          const sm = Number(bmMatch[2]);
          const futureMonths: string[] = [];
          for (let k = 1; k < item.months; k++) {
            const tot = sm - 1 + k;
            futureMonths.push(`${sy + Math.floor(tot / 12)}-${String((tot % 12) + 1).padStart(2, '0')}`);
          }
          const futurePending = futureMonths.length
            ? await this.prisma.feeTransaction.findMany({
                where: {
                  studentId: student.id,
                  id: { not: fee.id },
                  transactionType: 'RENT',
                  status: 'PENDING',
                  deletedAt: null,
                  billingMonth: { in: futureMonths },
                },
                select: { billingMonth: true, amount: true },
              })
            : [];
          const futureByMonth = new Map(futurePending.map((r) => [r.billingMonth, Number(r.amount)]));
          const fallbackRent = Number(student.rent || student.room?.rent || fee.amount || 0);
          totalPaise += Math.round(Number(fee.amount) * 100);
          for (const fm of futureMonths) {
            const amt = futureByMonth.has(fm) ? futureByMonth.get(fm)! : fallbackRent;
            totalPaise += Math.round(amt * 100);
          }
          continue;
        }
      }
      totalPaise += Math.round(Number(fee.amount) * 100) * item.months;
    }

    if (outstandingAmount > 0) {
      const outstandingInvoices = await this.prisma.feeTransaction.findMany({
        where: {
          studentId: student.id,
          status: 'PENDING',
          deletedAt: null,
          transactionType: { notIn: ['MESS', 'MESS DEDUCTION'] },
          description: { startsWith: 'Outstanding', mode: 'insensitive' },
        },
        select: { amount: true },
      });
      const confirmedPayments = await this.prisma.feeTransaction.findMany({
        where: {
          studentId: student.id,
          status: 'COMPLETED',
          deletedAt: null,
          transactionType: 'OUTSTANDING_PAYMENT',
        },
        select: { amount: true },
      });
      const remaining = roundMoney(
        Math.max(
          0,
          outstandingInvoices.reduce(
            (sum, row) => sum + Number(row.amount),
            0,
          ) -
          confirmedPayments.reduce((sum, row) => sum + Number(row.amount), 0),
        ),
      );
      if (outstandingAmount > remaining + 0.001) {
        throw new ConflictException(
          `Outstanding amount exceeds the current balance of ₹${remaining.toFixed(2)}.`,
        );
      }
      totalPaise += Math.round(outstandingAmount * 100);
    }

    if (totalPaise <= 0 || !Number.isSafeInteger(totalPaise)) {
      throw new BadRequestException('Payment total is invalid.');
    }

    const keyId = this.getKeyId();
    const localOrder = await this.prisma.razorpayOrder.create({
      data: {
        studentId: student.id,
        clientRequestId: dto.requestId,
        amountPaise: totalPaise,
        feeItems: feeItems as unknown as Prisma.InputJsonValue,
        outstandingAmountPaise: Math.round(outstandingAmount * 100),
        status: 'CREATING',
      },
    });

    try {
      const gatewayOrder = await this.createGatewayOrder({
        amount: totalPaise,
        currency: 'INR',
        payment: {
          capture: 'automatic',
          capture_options: {
            automatic_expiry_period: 12,
            manual_expiry_period: 7200,
            refund_speed: 'normal',
          },
        },
        receipt: localOrder.id,
        notes: {
          checkout_id: localOrder.id,
          student_id: student.id,
        },
      });
      const saved = await this.prisma.razorpayOrder.update({
        where: { id: localOrder.id },
        data: { orderId: gatewayOrder.id, status: 'CREATED' },
      });

      return {
        keyId,
        orderId: gatewayOrder.id,
        amount: gatewayOrder.amount,
        currency: gatewayOrder.currency,
        checkoutId: saved.id,
        studentName: student.name,
        email: student.emailId || undefined,
        contact: student.mobileNo || undefined,
      };
    } catch (error) {
      await this.prisma.razorpayOrder.update({
        where: { id: localOrder.id },
        data: { status: 'FAILED', paymentStatus: 'ORDER_CREATION_FAILED' },
      });
      this.logger.error(
        'Could not create Razorpay order.',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException(
        'Online payment is temporarily unavailable. Please try again later.',
      );
    }
  }

  async verifyCheckout(dto: VerifyRazorpayPaymentDto) {
    const secret = this.getKeySecret();
    const expected = createHmac('sha256', secret)
      .update(`${dto.razorpay_order_id}|${dto.razorpay_payment_id}`)
      .digest('hex');
    if (!this.safeHexEqual(expected, dto.razorpay_signature)) {
      throw new BadRequestException('Razorpay payment signature is invalid.');
    }

    const paymentMethod = await this.verifyProviderPayment(
      dto.razorpay_order_id,
      dto.razorpay_payment_id,
    );
    return this.applyCapturedPayment(
      dto.razorpay_order_id,
      dto.razorpay_payment_id,
      'captured',
      paymentMethod,
    );
  }

  async reconcileOrder(orderId: string) {
    const order = await this.prisma.razorpayOrder.findUnique({
      where: { orderId },
    });
    if (!order) throw new NotFoundException('Razorpay order was not found.');

    if (order.status === 'PAID' && order.paymentId) {
      return this.applyCapturedPayment(
        orderId,
        order.paymentId,
        order.paymentStatus || 'captured',
        order.paymentMethod || undefined,
      );
    }
    if (order.status === 'REFUND_REQUIRED') {
      return {
        duplicate: false,
        refundRequired: true,
        orderId,
        paymentId: order.paymentId,
        status: order.status,
        paymentStatus: order.paymentStatus,
        payments: [],
      };
    }

    let gatewayPayments: Awaited<
      ReturnType<Razorpay['orders']['fetchPayments']>
    >;
    try {
      gatewayPayments = await this.fetchOrderPayments(orderId);
    } catch (error) {
      this.logger.error(
        'Could not retrieve Razorpay order payments.',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException(
        'Unable to check payment status with Razorpay. Please try again.',
      );
    }

    const latestPayment = [...gatewayPayments.items].sort(
      (left, right) => right.created_at - left.created_at,
    )[0];
    const capturedPayment = gatewayPayments.items.find(
      (payment: any) =>
        payment.order_id === orderId &&
        payment.status === 'captured' &&
        payment.captured,
    );
    if (!capturedPayment) {
      const attemptCount = gatewayPayments.items?.length ?? gatewayPayments.count ?? 0;
      const staleUnfinishedAttempt =
        latestPayment?.status === 'created' &&
        Number.isFinite(latestPayment.created_at) &&
        Date.now() - latestPayment.created_at * 1000 >=
          PAYMENT_ATTEMPT_STALE_AFTER_MS;
      return {
        duplicate: false,
        orderId,
        paymentId: null,
        status: order.status,
        paymentStatus:
          attemptCount === 0 || staleUnfinishedAttempt
            ? 'abandoned'
            : (latestPayment?.status || order.paymentStatus || 'pending'),
        attemptCount,
        payments: [],
      };
    }

    const paymentMethod = await this.verifyProviderPayment(
      orderId,
      capturedPayment.id,
    );
    return this.applyCapturedPayment(
      orderId,
      capturedPayment.id,
      'captured',
      paymentMethod,
    );
  }

  async reconcileStudentOrders(studentId: string) {
    const orders = await this.prisma.razorpayOrder.findMany({
      where: {
        studentId,
        status: { in: ['CREATED', 'REFUND_REQUIRED'] },
        orderId: { not: null },
        createdAt: {
          gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { orderId: true },
    });

    let paymentApplied = false;
    let pendingOrderId: string | null = null;
    let refundRequired = false;
    for (const order of orders) {
      if (!order.orderId) continue;
      const result = await this.reconcileOrder(order.orderId);
      if (result.refundRequired) {
        refundRequired = true;
      } else if (
        ('status' in result && result.status === 'PAID') ||
        result.payments.length > 0
      ) {
        paymentApplied = true;
      } else if (
        'attemptCount' in result &&
        Number(result.attemptCount || 0) > 0 &&
        result.paymentStatus !== 'failed' &&
        result.paymentStatus !== 'abandoned' &&
        !pendingOrderId
      ) {
        pendingOrderId = order.orderId;
      }
    }

    return { paymentApplied, pendingOrderId, refundRequired };
  }

  /**
   * Periodically checks recent CREATED Razorpay orders against Razorpay's API
   * so payments captured after the browser closed (e.g. UPI intent) or when
   * webhooks are unavailable are still reconciled automatically.
   */
  @Cron('*/2 * * * *')
  async handlePendingReconciliationCron() {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return;
    }
    await this.reconcilePendingOrders(false);
  }

  async reconcilePendingOrders(force = false) {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return {
        skipped: true,
        reason: 'not_configured',
        checked: 0,
        applied: 0,
        refundRequired: 0,
        failed: 0,
      };
    }
    if (this.isReconcilingPending) {
      return {
        skipped: true,
        reason: 'in_progress',
        checked: 0,
        applied: 0,
        refundRequired: 0,
        failed: 0,
      };
    }
    const now = Date.now();
    if (!force && now - this.lastPendingReconcileAt < PENDING_RECONCILE_COOLDOWN_MS) {
      return {
        skipped: true,
        reason: 'cooldown',
        checked: 0,
        applied: 0,
        refundRequired: 0,
        failed: 0,
      };
    }

    this.isReconcilingPending = true;
    this.lastPendingReconcileAt = now;
    try {
      const orders = await this.prisma.razorpayOrder.findMany({
        where: {
          status: 'CREATED',
          orderId: { not: null },
          createdAt: {
            gte: new Date(now - PENDING_RECONCILE_LOOKBACK_MS),
            lte: new Date(now - PENDING_RECONCILE_MIN_AGE_MS),
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { orderId: true },
      });

      let checked = 0;
      let applied = 0;
      let refundRequired = 0;
      let failed = 0;

      for (const order of orders) {
        if (!order.orderId) continue;
        checked += 1;
        try {
          const result = await this.reconcileOrder(order.orderId);
          if (result.refundRequired) {
            refundRequired += 1;
          } else if (
            ('status' in result && result.status === 'PAID') ||
            (result.payments?.length ?? 0) > 0
          ) {
            applied += 1;
          }
        } catch (error) {
          failed += 1;
          this.logger.warn(
            `Pending Razorpay order ${order.orderId} reconciliation failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (applied > 0 || refundRequired > 0) {
        this.logger.log(
          `Reconciled pending Razorpay orders: checked=${checked}, applied=${applied}, refundRequired=${refundRequired}, failed=${failed}`,
        );
      }

      return {
        skipped: false,
        checked,
        applied,
        refundRequired,
        failed,
      };
    } finally {
      this.isReconcilingPending = false;
    }
  }

  async handleWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    body: any,
  ) {
    if (!rawBody || !signature) {
      throw new BadRequestException('Missing raw webhook body or signature.');
    }
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      throw new ServiceUnavailableException(
        'Razorpay webhook verification is not configured.',
      );
    }
    const expected = createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');
    if (!this.safeHexEqual(expected, signature)) {
      throw new BadRequestException('Razorpay webhook signature is invalid.');
    }

    const event = body?.event;
    const payment = body?.payload?.payment?.entity;
    if (!payment?.order_id || !payment?.id) {
      throw new BadRequestException(
        'Webhook payload has no payment order details.',
      );
    }

    if (event === 'payment.failed') {
      await this.prisma.razorpayOrder.updateMany({
        where: { orderId: payment.order_id, status: 'CREATED' },
        data: { paymentStatus: 'failed' },
      });
      return { received: true };
    }
    if (event !== 'payment.captured' && event !== 'order.paid') {
      return { received: true, ignored: true };
    }

    const paymentMethod = await this.verifyProviderPayment(
      payment.order_id,
      payment.id,
    );
    await this.applyCapturedPayment(
      payment.order_id,
      payment.id,
      'captured',
      paymentMethod,
    );
    return { received: true };
  }

  private async verifyProviderPayment(orderId: string, paymentId: string) {
    const gateway = new Razorpay({
      key_id: this.getKeyId(),
      key_secret: this.getKeySecret(),
    });
    let payment: {
      order_id: string;
      amount: number | string;
      currency: string;
      status: string;
      method?: string;
    };
    try {
      payment = await gateway.payments.fetch(paymentId);
    } catch (error) {
      this.logger.error(
        'Could not retrieve Razorpay payment status.',
        error instanceof Error ? error.message : String(error),
      );
      throw new ServiceUnavailableException(
        'Unable to verify payment status with Razorpay. Please retry verification.',
      );
    }

    const localOrder = await this.prisma.razorpayOrder.findUnique({
      where: { orderId },
      select: { amountPaise: true, currency: true },
    });
    if (!localOrder)
      throw new NotFoundException('Razorpay order was not found.');
    if (
      payment.order_id !== orderId ||
      Number(payment.amount) !== localOrder.amountPaise ||
      payment.currency !== localOrder.currency
    ) {
      throw new BadRequestException(
        'Razorpay payment does not match the recorded order amount.',
      );
    }
    if (payment.status !== 'captured') {
      throw new BadRequestException(
        `Razorpay payment is not captured (status: ${payment.status}).`,
      );
    }
    return payment.method;
  }

  private fetchOrderPayments(orderId: string) {
    return new Razorpay({
      key_id: this.getKeyId(),
      key_secret: this.getKeySecret(),
    }).orders.fetchPayments(orderId);
  }

  private createGatewayOrder(order: GatewayOrderRequest) {
    return new Razorpay({
      key_id: this.getKeyId(),
      key_secret: this.getKeySecret(),
    }).orders.create(order);
  }

  private async applyCapturedPayment(
    orderId: string,
    paymentId: string,
    paymentStatus: string,
    paymentMethod?: string,
    attempt = 1,
  ): Promise<{
    duplicate: boolean;
    refundRequired?: boolean;
    orderId: string;
    paymentId: string;
    payments: Array<Prisma.FeeTransactionGetPayload<{}>>;
  }> {
    try {
      const txResult = await this.prisma.$transaction(
        async (tx) => {
          const order = await tx.razorpayOrder.findUnique({
            where: { orderId },
          });
          if (!order)
            throw new NotFoundException('Razorpay order was not found.');

          if (order.status === 'PAID') {
            if (order.paymentId !== paymentId) {
              throw new ConflictException(
                'A different payment has already been applied to this order.',
              );
            }
            const existingTransactions = await tx.feeTransaction.findMany({
              where: { razorpayOrderId: orderId },
              orderBy: { createdAt: 'asc' },
            });
            return {
              duplicate: true,
              orderId,
              paymentId,
              payments: existingTransactions,
            };
          }
          if (order.status === 'REFUND_REQUIRED') {
            throw new ConflictException(
              'This captured payment requires manual reconciliation. Do not retry checkout.',
            );
          }

          const selections = this.readFeeItems(order.feeItems);
          const feeIds = selections
            .map((item) => item.feeId)
            .filter((id) => id !== '__UPCOMING_RENT__' && !id.startsWith('__LIVE_FINE__'));
          const fees = feeIds.length
            ? await tx.feeTransaction.findMany({
              where: {
                id: { in: feeIds },
                studentId: order.studentId,
                status: 'PENDING',
                deletedAt: null,
              },
            })
            : [];
          if (fees.length !== feeIds.length) {
            await tx.razorpayOrder.update({
              where: { id: order.id },
              data: {
                status: 'REFUND_REQUIRED',
                paymentId,
                paymentStatus: 'captured_but_fee_changed',
                paymentMethod,
              },
            });
            return {
              duplicate: false,
              refundRequired: true,
              orderId,
              paymentId,
              payments: [],
            };
          }

          const paidDate = new Date();
          const feeById = new Map(fees.map((fee) => [fee.id, fee]));
          const paidItems: any[] = [];
          let rentPaidUntil: Date | undefined;
          const studentForRent = selections.some((s) => s.feeId === '__UPCOMING_RENT__')
            ? await tx.student.findUnique({
                where: { id: order.studentId },
                select: { rent: true, advanceRentBalance: true, room: { select: { rent: true } } },
              })
            : null;
          const feeUpdates = await Promise.all(
            selections.map(async (selection) => {
              if (selection.feeId === '__UPCOMING_RENT__') {
                const monthlyRent = Number(studentForRent?.rent || studentForRent?.room?.rent || 0);
                const grossPaise = Math.round(monthlyRent * 100) * selection.months;
                const advBalance = Number(studentForRent?.advanceRentBalance || 0);
                const creditPaise = Math.min(Math.round(advBalance * 100), grossPaise);
                const creditUsed = creditPaise / 100;
                const finalAmount = Math.max(0, grossPaise - creditPaise) / 100;
                if (creditUsed > 0) {
                  const nextBal = Math.max(0, Math.round((advBalance - creditUsed) * 100) / 100);
                  await tx.student.update({
                    where: { id: order.studentId },
                    data: { advanceRentBalance: nextBal },
                  });
                }
                const billingMonth = selection.billingMonth || undefined;
                const monthNamesFull = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
                const bmMatch = String(billingMonth || '').match(/^(\d{4})-(\d{1,2})$/);
                const startLabel = bmMatch
                  ? `${monthNamesFull[Number(bmMatch[2]) - 1] || ''} ${bmMatch[1]}`
                  : monthNamesFull[paidDate.getMonth()] + ' ' + paidDate.getFullYear();
                const creditSuffix =
                  creditUsed > 0
                    ? ` (₹${creditUsed.toLocaleString('en-IN')} adjusted from Advance Rent)`
                    : '';
                const baseDesc = `Room Rent for ${startLabel}${creditSuffix}`;
                const description = this.buildPaidDescription(
                  baseDesc,
                  selection.months,
                  paymentId,
                );
                rentPaidUntil = this.getPaidUntil(
                  baseDesc,
                  selection.months,
                  paidDate,
                  billingMonth,
                );
                return tx.feeTransaction.create({
                  data: {
                    studentId: order.studentId,
                    transactionType: 'RENT',
                    amount: finalAmount,
                    status: 'COMPLETED',
                    billingMonth,
                    description,
                    paymentMode: 'RAZORPAY',
                    paidDate,
                    razorpayOrderId: orderId,
                    razorpayPaymentId: paymentId,
                    paymentStatus,
                    paymentMethod,
                  },
                });
              }
              if (selection.feeId.startsWith('__LIVE_FINE__')) {
                const fineKey = selection.feeId.replace('__LIVE_FINE__', '');
                const label = fineKey === 'rent' ? 'Rent' : fineKey === 'eb' ? 'EB' : 'Mess';
                // Evaluate fine as of order creation date in IST so the recorded fine
                // matches the exact amount charged in Razorpay even across midnight.
                const orderIstYmd = toIstYmd(order.createdAt ? new Date(order.createdAt) : paidDate);
                const quote =
                  typeof this.feesService?.previewFine === 'function'
                    ? await this.feesService.previewFine(order.studentId, orderIstYmd)
                    : null;
                const entry = Array.isArray((quote as any)?.fines)
                  ? (quote as any).fines.find((f: any) => f.key === fineKey)
                  : null;
                const fineAmount = Number(entry?.amount || 0);
                const latestMonth =
                  Array.isArray(entry?.months) && entry.months.length > 0
                    ? entry.months[entry.months.length - 1]
                    : null;
                const billingMonth = selection.billingMonth || latestMonth?.billingMonth || undefined;
                const baseDesc = `Late fine accumulation - ${label}${latestMonth?.monthLabel ? ` (${latestMonth.monthLabel})` : ''} for ${Number(entry?.daysOverdue || 0)} days overdue (₹${Number(entry?.rate || 0)}/day)`;
                const description = this.buildPaidDescription(baseDesc, 1, paymentId);

                await tx.feeTransaction.deleteMany?.({
                  where: {
                    studentId: order.studentId,
                    transactionType: 'FINE',
                    status: 'PENDING',
                    deletedAt: null,
                    description: { startsWith: `Late fine accumulation - ${label}`, mode: 'insensitive' },
                    ...(billingMonth ? { billingMonth } : {}),
                  },
                });

                return tx.feeTransaction.create({
                  data: {
                    studentId: order.studentId,
                    transactionType: 'FINE',
                    amount: fineAmount,
                    status: 'COMPLETED',
                    billingMonth,
                    description,
                    paymentMode: 'RAZORPAY',
                    paidDate,
                    razorpayOrderId: orderId,
                    razorpayPaymentId: paymentId,
                    paymentStatus,
                    paymentMethod,
                  },
                });
              }
              const fee = feeById.get(selection.feeId);
              if (
                !fee ||
                String(fee.transactionType).toUpperCase().startsWith('MESS') ||
                /^\s*outstanding\b/i.test(String(fee.description || ''))
              ) {
                throw new ConflictException(
                  'A selected fee is no longer eligible for online payment.',
                );
              }
              let finalAmount =
                (Math.round(Number(fee.amount) * 100) * selection.months) / 100;
              if (String(fee.transactionType).toUpperCase() === 'RENT' && selection.months > 1) {
                const bmMatch = String(fee.billingMonth || '').match(/^(\d{4})-(\d{1,2})$/);
                if (bmMatch) {
                  const sy = Number(bmMatch[1]);
                  const sm = Number(bmMatch[2]);
                  const futureMonths: string[] = [];
                  for (let k = 1; k < selection.months; k++) {
                    const tot = sm - 1 + k;
                    futureMonths.push(`${sy + Math.floor(tot / 12)}-${String((tot % 12) + 1).padStart(2, '0')}`);
                  }
                  const futurePending = futureMonths.length
                    ? await tx.feeTransaction.findMany({
                        where: {
                          studentId: order.studentId,
                          id: { not: fee.id },
                          transactionType: 'RENT',
                          status: 'PENDING',
                          deletedAt: null,
                          billingMonth: { in: futureMonths },
                        },
                        select: { id: true, billingMonth: true, amount: true },
                      })
                    : [];
                  const futureByMonth = new Map(futurePending.map((r) => [r.billingMonth, Number(r.amount)]));
                  const stRentRow = await tx.student.findUnique({
                    where: { id: order.studentId },
                    select: { rent: true, room: { select: { rent: true } } },
                  });
                  const fallbackRent = Number(stRentRow?.rent || stRentRow?.room?.rent || fee.amount || 0);
                  let sumPaise = Math.round(Number(fee.amount) * 100);
                  for (const fm of futureMonths) {
                    const amt = futureByMonth.has(fm) ? futureByMonth.get(fm)! : fallbackRent;
                    sumPaise += Math.round(amt * 100);
                  }
                  finalAmount = sumPaise / 100;
                  if (futurePending.length > 0) {
                    await tx.feeTransaction.updateMany({
                      where: { id: { in: futurePending.map((r) => r.id) } },
                      data: { deletedAt: paidDate, deletedBy: 'COVERED_BY_MULTI_MONTH_RENT' },
                    });
                  }
                }
              }
              const description = this.buildPaidDescription(
                fee.description || '',
                selection.months,
                paymentId,
              );
              const result = await tx.feeTransaction.updateMany({
                where: {
                  id: fee.id,
                  studentId: order.studentId,
                  status: 'PENDING',
                  amount: fee.amount,
                },
                data: {
                  status: 'COMPLETED',
                  amount: finalAmount,
                  description,
                  paymentMode: 'RAZORPAY',
                  paidDate,
                  razorpayOrderId: orderId,
                  razorpayPaymentId: paymentId,
                  paymentStatus,
                  paymentMethod,
                },
              });
              if (result.count !== 1) {
                throw new ConflictException(
                  'A selected fee changed during payment processing.',
                );
              }
              if (String(fee.transactionType).toUpperCase() === 'RENT') {
                rentPaidUntil = this.getPaidUntil(
                  fee.description || '',
                  selection.months,
                  paidDate,
                  fee.billingMonth,
                );
              }
              if (String(fee.transactionType).toUpperCase() === 'ADVANCE' && finalAmount > 0) {
                await tx.student.update({
                  where: { id: order.studentId },
                  data: { advance: { increment: finalAmount } },
                });
              }
              return tx.feeTransaction.findUnique({ where: { id: fee.id } });
            }),
          );
          paidItems.push(...feeUpdates.filter(Boolean));

          const outstandingAmount = order.outstandingAmountPaise / 100;
          if (outstandingAmount > 0) {
            const outstandingResult =
              await this.feesService.applyVerifiedRazorpayOutstandingPayment(
                tx,
                order.studentId,
                outstandingAmount,
                orderId,
                paymentId,
                paymentStatus,
                paymentMethod,
                paidDate,
              );
            paidItems.push(...outstandingResult.payments);
          }

          if (rentPaidUntil) {
            await tx.student.update({
              where: { id: order.studentId },
              data: { rentPaidUntil },
            });
          }

          await tx.razorpayOrder.update({
            where: { id: order.id },
            data: {
              status: 'PAID',
              paymentId,
              paymentStatus,
              paymentMethod,
            },
          });

          return {
            duplicate: false,
            orderId,
            paymentId,
            payments: paidItems,
            _notify: {
              studentId: order.studentId,
              amountPaise: order.amountPaise,
              paidDate,
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      if (!txResult.duplicate && !txResult.refundRequired && '_notify' in txResult && txResult._notify) {
        const { studentId, amountPaise, paidDate } = txResult._notify;
        this.dispatchOnlinePaymentReceipt(
          studentId,
          paymentId,
          amountPaise,
          paidDate,
          txResult.payments,
        );
      }

      const { _notify: _, ...response } = txResult as typeof txResult & { _notify?: unknown };
      return response;
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2034' && attempt < 3) {
        return this.applyCapturedPayment(
          orderId,
          paymentId,
          paymentStatus,
          paymentMethod,
          attempt + 1,
        );
      }

      if (
        error instanceof BadRequestException ||
        error instanceof ConflictException
      ) {
        const markedForReview = await this.prisma.razorpayOrder.updateMany({
          where: {
            orderId,
            status: { in: ['CREATED', 'FAILED'] },
          },
          data: {
            status: 'REFUND_REQUIRED',
            paymentId,
            paymentStatus: 'captured_requires_reconciliation',
            paymentMethod,
          },
        });
        if (markedForReview.count === 1) {
          this.logger.error(
            `Captured Razorpay payment ${paymentId} requires manual reconciliation for order ${orderId}.`,
          );
          return {
            duplicate: false,
            refundRequired: true,
            orderId,
            paymentId,
            payments: [],
          };
        }
      }
      throw error;
    }
  }

  private dispatchOnlinePaymentReceipt(
    studentId: string,
    paymentId: string,
    amountPaise: number,
    paidDate: Date,
    paidItems: any[],
  ) {
    if (!this.prisma.student?.findUnique || !this.whatsapp?.sendFeeReceipt) {
      return;
    }
    this.prisma.student
      .findUnique({
        where: { id: studentId },
        select: {
          name: true,
          regNo: true,
          manualRegsiName: true,
          roomNo: true,
          mobileNo: true,
          fatherMobileNo: true,
        },
      })
      .then((student) => {
        if (!student) return;
        const phone = student.mobileNo || student.fatherMobileNo;
        if (!phone) return;
        const totalPaid =
          (amountPaise || 0) / 100 ||
          paidItems.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        const invoiceNo = paidItems.find((p) => p.invoiceNumber)?.invoiceNumber;
        this.whatsapp
          .sendFeeReceipt(phone, {
            studentName: student.name,
            regNo: student.manualRegsiName || student.regNo,
            roomNo: student.roomNo || undefined,
            invoiceNo,
            refNo: paymentId,
            amount: totalPaid,
            paymentMode: 'RAZORPAY ONLINE',
            receiptDate: paidDate.toLocaleDateString('en-GB'),
            items: paidItems.map((p: any) => {
              const rawDesc = String(p.description || '');
              const baseDesc =
                rawDesc.split('|')[0]?.trim() || p.transactionType || 'Fee';
              const itemAmt = Number(p.amount || 0);
              const mMatch = rawDesc.match(
                /Paid for (\d+) Months\s*(?:\(([^)]+)\))?/i,
              );
              let desc = baseDesc;
              if (mMatch) {
                const cnt = parseInt(mMatch[1], 10);
                const period = mMatch[2] ? ` (${mMatch[2]})` : '';
                const perMonth =
                  cnt > 0 ? Math.round((itemAmt / cnt) * 100) / 100 : 0;
                const rate =
                  perMonth > 0
                    ? ` (@ Rs. ${perMonth.toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                      })}/month)`
                    : '';
                desc = `${baseDesc}\nPaid for ${cnt} Months${period}${rate}`;
              }
              return {
                description: desc,
                type: p.transactionType || 'Fee',
                amount: itemAmt,
              };
            }),
          })
          .catch((err) =>
            console.error('Automated WhatsApp dispatch error:', err),
          );
      })
      .catch(() => {});
  }

  private buildPaidDescription(
    description: string,
    months: number,
    paymentId: string,
  ) {
    let result = description;
    if (months > 1) {
      result += ` | Paid for ${months} Months`;
    }
    result += ` | Ref: Razorpay ${paymentId}`;
    return result;
  }

  private getPaidUntil(
    description: string,
    months: number,
    paidDate: Date,
    billingMonth?: string | null,
  ) {
    const bmMatch = String(billingMonth || '').trim().match(/^(\d{4})-(\d{1,2})$/);
    let startYear: number;
    let monthIndex: number;
    if (bmMatch) {
      startYear = Number(bmMatch[1]);
      monthIndex = Math.max(0, Math.min(11, Number(bmMatch[2]) - 1));
    } else {
      const monthNames = [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ];
      const yearMatch = description.match(/\b(20\d{2})\b/);
      startYear = yearMatch ? Number(yearMatch[1]) : paidDate.getFullYear();
      const startMonth = monthNames.findIndex((name) =>
        description.toLowerCase().includes(name.toLowerCase()),
      );
      monthIndex = startMonth >= 0 ? startMonth : paidDate.getMonth();
    }
    const lastMonthIndex = monthIndex + months - 1;
    return new Date(
      startYear + Math.floor(lastMonthIndex / 12),
      (lastMonthIndex % 12) + 1,
      0,
      12,
      0,
      0,
    );
  }

  private normalizeFeeItems(items: StoredFeeItem[]) {
    if (!Array.isArray(items)) {
      throw new BadRequestException('Selected fees must be an array.');
    }
    return items
      .map((item) => ({
        feeId: String(item.feeId),
        months: Number(item.months),
      }))
      .sort((left, right) => left.feeId.localeCompare(right.feeId));
  }

  private readFeeItems(value: Prisma.JsonValue): StoredFeeItem[] {
    if (!Array.isArray(value)) {
      throw new ConflictException(
        'Stored Razorpay order fee details are invalid.',
      );
    }
    return value.map((item) => {
      if (
        !item ||
        typeof item !== 'object' ||
        !('feeId' in item) ||
        typeof item.feeId !== 'string' ||
        !('months' in item) ||
        typeof item.months !== 'number'
      ) {
        throw new ConflictException(
          'Stored Razorpay order fee details are invalid.',
        );
      }
      return {
        feeId: item.feeId,
        months: item.months,
        ...(typeof (item as any).billingMonth === 'string'
          ? { billingMonth: (item as any).billingMonth }
          : {}),
      };
    });
  }

  private safeHexEqual(expectedHex: string, actualHex: string) {
    if (
      !/^[\da-f]+$/i.test(actualHex) ||
      actualHex.length !== expectedHex.length
    ) {
      return false;
    }
    return timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(actualHex, 'hex'),
    );
  }

  private getKeyId() {
    const keyId = process.env.RAZORPAY_KEY_ID;
    if (!keyId) {
      throw new ServiceUnavailableException(
        'Online payments are not configured. Contact the hostel office.',
      );
    }
    return keyId;
  }

  private getKeySecret() {
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      throw new ServiceUnavailableException(
        'Online payments are not configured. Contact the hostel office.',
      );
    }
    return secret;
  }
}
