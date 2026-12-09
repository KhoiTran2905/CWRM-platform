import { Module } from '@nestjs/common';
import { AlertController } from './alert.controller.js';
import { AlertService } from './alert.service.js';
import { RiskAiContext } from './risk-ai-context.js';
import { RiskSnapshotService } from './risk-snapshot.service.js';
import { RiskController } from './risk.controller.js';

@Module({
  controllers: [RiskController, AlertController],
  providers: [RiskSnapshotService, RiskAiContext, AlertService],
  exports: [RiskSnapshotService, RiskAiContext],
})
export class RiskModule {}
