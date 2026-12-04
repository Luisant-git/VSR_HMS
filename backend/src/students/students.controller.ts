import { Controller, Get, Post, Body, Param, Patch, Query } from '@nestjs/common';
import { StudentsService } from './students.service';
import { FineCronService } from './fine-cron.service';

import { MonthlyFeeCronService } from './monthly-fee-cron.service';

@Controller('students')
export class StudentsController {
  constructor(
    private readonly studentsService: StudentsService,
    private readonly fineCronService: FineCronService,
    private readonly monthlyFeeCronService: MonthlyFeeCronService
  ) { }

  @Post()
  create(@Body() createStudentDto: any) {
    return this.studentsService.create(createStudentDto);
  }

  @Get('next-regsi')
  getNextRegsiName() {
    return this.studentsService.getNextRegsiName();
  }

  @Get()
  findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('roomFilter') roomFilter?: string,
    @Query('blockFilter') blockFilter?: string,
    @Query('collegeFilter') collegeFilter?: string,
    @Query('collegeCategory') collegeCategory?: string,
    @Query('sortFilter') sortFilter?: string,
    @Query('feeFilter') feeFilter?: string,
    @Query('statusFilter') statusFilter?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('includeTransactions') includeTransactions?: string,
  ) {
    return this.studentsService.findAll({
      page: page ? parseInt(page) : undefined,
      limit: limit ? parseInt(limit) : undefined,
      search,
      roomFilter,
      blockFilter,
      collegeFilter,
      collegeCategory,
      sortFilter,
      feeFilter,
      statusFilter,
      fromDate,
      toDate,
      includeTransactions: includeTransactions !== 'false',
    });
  }

  @Get('mobile/:mobileNo')
  findByMobile(@Param('mobileNo') mobileNo: string) {
    return this.studentsService.findByMobile(mobileNo);
  }

  @Post('portal-otp/send')
  sendPortalOtp(@Body() body: { mobileNo: string }) {
    return this.studentsService.sendPortalOtp(body?.mobileNo);
  }

  @Post('portal-otp/verify')
  verifyPortalOtp(@Body() body: { mobileNo: string; otp: string }) {
    return this.studentsService.verifyPortalOtp(body?.mobileNo, body?.otp);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.studentsService.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateStudentDto: any) {
    return this.studentsService.update(id, updateStudentDto);
  }

  @Post('actions/trigger-fines')
  async triggerFines() {
    await this.fineCronService.handleDailyFines();
    return { message: 'Fines calculation triggered successfully' };
  }

  @Post('actions/trigger-monthly-fees')
  async triggerMonthlyFees() {
    await this.monthlyFeeCronService.handleMonthlyFees();
    return { message: 'Monthly fees generated successfully' };
  }

  @Post('actions/sync-vacated')
  async syncVacated() {
    return this.studentsService.syncVacatedStatus();
  }

  @Post('actions/sync-rent-invoices')
  async syncRentInvoices() {
    return this.studentsService.syncRentInvoices();
  }
}
