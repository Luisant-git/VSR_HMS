import { Module } from '@nestjs/common';
import { MessAttendanceController } from './mess-attendance.controller';
import { MessAttendanceService } from './mess-attendance.service';
@Module({
  controllers: [MessAttendanceController],
  providers: [MessAttendanceService]
})
export class MessAttendanceModule {}
