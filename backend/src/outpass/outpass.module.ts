import { Module } from '@nestjs/common';
import { OutpassService } from './outpass.service';
import { OutpassController } from './outpass.controller';
@Module({
  controllers: [OutpassController],
  providers: [OutpassService],
})
export class OutpassModule {}
