import { Module } from '@nestjs/common';
import { BiometricAttendanceController } from './biometric-attendance.controller';
import { BiometricAttendanceService } from './biometric-attendance.service';
@Module({
  controllers: [BiometricAttendanceController],
  providers: [BiometricAttendanceService],
})
export class BiometricAttendanceModule {}
