import { Module } from '@nestjs/common';
import { MessDeductionController } from './mess-deduction.controller';
import { MessDeductionService } from './mess-deduction.service';
@Module({
  controllers: [MessDeductionController],
  providers: [MessDeductionService],
})
export class MessDeductionModule {}
