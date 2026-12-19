import { Module } from '@nestjs/common';
import { StaffSalaryController } from './staff-salary.controller';
import { StaffSalaryService } from './staff-salary.service';
@Module({
  controllers: [StaffSalaryController],
  providers: [StaffSalaryService],
  exports: [StaffSalaryService],
})
export class StaffSalaryModule {}
