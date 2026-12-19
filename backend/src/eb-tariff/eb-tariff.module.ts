import { Module } from '@nestjs/common';
import { EbTariffController } from './eb-tariff.controller';
import { EbTariffService } from './eb-tariff.service';
@Module({
  controllers: [EbTariffController],
  providers: [EbTariffService],
  exports: [EbTariffService],
})
export class EbTariffModule {}
