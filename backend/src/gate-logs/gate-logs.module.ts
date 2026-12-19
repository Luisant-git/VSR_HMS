import { Module } from '@nestjs/common';
import { GateLogsService } from './gate-logs.service';
import { GateLogsController } from './gate-logs.controller';
@Module({
  providers: [GateLogsService],
  controllers: [GateLogsController]
})
export class GateLogsModule {}
