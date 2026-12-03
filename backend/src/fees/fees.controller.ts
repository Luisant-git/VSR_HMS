import { Controller, Get, Post, Body, Patch, Param, Delete, Headers, RawBody, Query, Req, UseGuards, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { FeesService } from './fees.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RazorpayPaymentService } from './razorpay-payment.service';
import { CreateFeeDto } from './dto/create-fee.dto';
import { UpdateFeeDto } from './dto/update-fee.dto';
import { PayOutstandingDto } from './dto/pay-outstanding.dto';
import { CreateRazorpayOrderDto } from './dto/create-razorpay-order.dto';
import { VerifyRazorpayPaymentDto } from './dto/verify-razorpay-payment.dto';
import { ReconcileRazorpayOrderDto } from './dto/reconcile-razorpay-order.dto';
import { ReconcileRazorpayStudentDto } from './dto/reconcile-razorpay-student.dto';
import { ImportFeesDto } from './dto/import-fees.dto';

@Controller('fees')
export class FeesController {
  constructor(
    private readonly feesService: FeesService,
    private readonly razorpayPaymentService: RazorpayPaymentService,
  ) {}

  @Post()
  create(@Body() createFeeDto: CreateFeeDto) {
    return this.feesService.create(createFeeDto);
  }

  @Post('import')
  importFees(@Body() dto: ImportFeesDto) {
    return this.feesService.importFeeEdits(dto);
  }

  @Post('pay-outstanding')
  payOutstanding(@Body() payOutstandingDto: PayOutstandingDto) {
    return this.feesService.payOutstanding(payOutstandingDto);
  }

  @Post('advance-rent')
  addAdvanceRent(
    @Body()
    body: {
      studentId: string;
      amount: number;
      paymentMode?: string;
      referenceNumber?: string;
      notes?: string;
      paidDate?: string;
      invoiceNumber?: string;
    },
  ) {
    return this.feesService.addAdvanceRent(body);
  }

  @Post('consume-advance-rent')
  consumeAdvanceRent(@Body() body: { studentId: string; amount: number }) {
    return this.feesService.consumeAdvanceRent(body);
  }

  @Post('razorpay/order')
  createRazorpayOrder(@Body() dto: CreateRazorpayOrderDto) {
    return this.razorpayPaymentService.createOrder(dto);
  }

  @Post('razorpay/verify')
  verifyRazorpayPayment(@Body() dto: VerifyRazorpayPaymentDto) {
    return this.razorpayPaymentService.verifyCheckout(dto);
  }

  @Post('razorpay/reconcile')
  reconcileRazorpayOrder(@Body() dto: ReconcileRazorpayOrderDto) {
    return this.razorpayPaymentService.reconcileOrder(dto.orderId);
  }

  @Post('razorpay/reconcile-student')
  reconcileRazorpayStudent(@Body() dto: ReconcileRazorpayStudentDto) {
    return this.razorpayPaymentService.reconcileStudentOrders(dto.studentId);
  }

  @Post('razorpay/reconcile-pending')
  reconcilePendingRazorpayOrders(@Body() body?: { force?: boolean }) {
    return this.razorpayPaymentService.reconcilePendingOrders(Boolean(body?.force));
  }

  @Post('razorpay/webhook')
  razorpayWebhook(
    @RawBody() rawBody: Buffer | undefined,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Body() body: unknown,
  ) {
    return this.razorpayPaymentService.handleWebhook(rawBody, signature, body);
  }

  @Get()
  findAll() {
    return this.feesService.findAll();
  }

  @Get('trash')
  @UseGuards(JwtAuthGuard)
  findTrash(@Req() req: any) {
    this.assertDeveloper(req);
    return this.feesService.findTrash();
  }

  @Get('razorpay/logs')
  @UseGuards(JwtAuthGuard)
  findRazorpayLogs(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
    @Query('studentSearch') studentSearch?: string,
  ) {
    this.assertDeveloper(req);

    const normalizedStudentSearch = studentSearch?.trim();
    if (normalizedStudentSearch && normalizedStudentSearch.length > 100) {
      throw new BadRequestException('Student search must be 100 characters or fewer.');
    }

    const allowedStatuses = ['CREATED', 'CAPTURED', 'REFUNDED', 'FAILED', 'TIMED_OUT'];
    if (status && status !== 'ALL' && !allowedStatuses.includes(status)) {
      throw new BadRequestException('Invalid Razorpay payment status filter.');
    }

    const parseDate = (value: string | undefined, field: string) => {
      if (!value) return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new BadRequestException(`${field} must be a date in YYYY-MM-DD format.`);
      }
      const date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException(`${field} is not a valid date.`);
      }
      return date;
    };

    const startDate = parseDate(fromDate, 'fromDate');
    const endDate = parseDate(toDate, 'toDate');
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('fromDate must be on or before toDate.');
    }

    const pageNumber = Number(page);
    const pageSize = Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
      throw new BadRequestException('page must be a positive integer.');
    }
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new BadRequestException('limit must be an integer between 1 and 100.');
    }

    const endExclusive = endDate
      ? new Date(endDate.getTime() + 24 * 60 * 60 * 1000)
      : undefined;
    return this.razorpayPaymentService.findDeveloperLogs({
      status: status === 'ALL' ? undefined : status,
      fromDate: startDate,
      toDate: endExclusive,
      page: pageNumber,
      limit: pageSize,
      studentSearch: normalizedStudentSearch || undefined,
    });
  }

  @Post('trash')
  @UseGuards(JwtAuthGuard)
  moveToTrash(@Req() req: any, @Body() body: { ids: string[] }) {
    this.assertDeveloper(req);
    return this.feesService.moveToTrash(Array.isArray(body?.ids) ? body.ids : [], req.user.userId);
  }

  @Post('trash/restore')
  @UseGuards(JwtAuthGuard)
  restoreTrashRows(@Req() req: any, @Body() body: { ids: string[] }) {
    this.assertDeveloper(req);
    return this.feesService.restoreFromTrash(Array.isArray(body?.ids) ? body.ids : []);
  }

  @Patch(':id/restore')
  @UseGuards(JwtAuthGuard)
  restoreFromTrash(@Req() req: any, @Param('id') id: string) {
    this.assertDeveloper(req);
    return this.feesService.restoreFromTrash([id]);
  }

  @Get('student/:studentId')
  findByStudent(@Param('studentId') studentId: string) {
    return this.feesService.findByStudent(studentId);
  }

  @Get('fine-preview/:studentId')
  finePreview(
    @Param('studentId') studentId: string,
    @Query('asOfDate') asOfDate: string,
  ) {
    return this.feesService.previewFine(studentId, asOfDate);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.feesService.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateFeeDto: UpdateFeeDto) {
    return this.feesService.update(id, updateFeeDto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  remove(@Req() req: any, @Param('id') id: string) {
    this.assertDeveloper(req);
    return this.feesService.remove(id, req.user.userId);
  }

  private assertDeveloper(req: any) {
    if (req.user?.role !== 'DEVELOPER') {
      throw new UnauthorizedException('Only DEVELOPER can manage the fee trash.');
    }
  }
}
