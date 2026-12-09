import { Module } from '@nestjs/common';
import { RiskAiContext } from './risk-ai-context.js';
import { RiskSnapshotService } from './risk-snapshot.service.js';
import { RiskController } from './risk.controller.js';

@Module({
  controllers: [RiskController],
  providers: [RiskSnapshotService, RiskAiContext],
  exports: [RiskSnapshotService, RiskAiContext],
})
export class RiskModule {}
