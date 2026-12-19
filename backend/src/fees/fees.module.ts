import { Module } from '@nestjs/common';
import { FeesService } from './fees.service';
import { FeesController } from './fees.controller';
import { RazorpayPaymentService } from './razorpay-payment.service';

@Module({
  providers: [FeesService, RazorpayPaymentService],
  controllers: [FeesController]
})
export class FeesModule {}
