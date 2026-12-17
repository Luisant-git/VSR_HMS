import { Controller, Get, Query } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { ProfitLossQueryDto } from './dto/profit-loss-query.dto';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('profit-loss')
  getProfitLoss(@Query() query: ProfitLossQueryDto) {
    return this.reportsService.getProfitLoss(query);
  }
}
