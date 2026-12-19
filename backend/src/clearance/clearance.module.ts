import { Module } from '@nestjs/common';
import { ClearanceService } from './clearance.service';
import { ClearanceController } from './clearance.controller';
@Module({
  controllers: [ClearanceController],
  providers: [ClearanceService],
})
export class ClearanceModule {}
