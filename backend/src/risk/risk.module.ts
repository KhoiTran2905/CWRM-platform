import { Global, Module } from '@nestjs/common';
import { AssignmentModule } from '../assignment/assignment.module.js';
import { CapacityModule } from '../capacity/capacity.module.js';
import { TaskRiskReader } from '../task/task-risk.reader.js';
import { TaskModule } from '../task/task.module.js';
import { AlertController } from './alert.controller.js';
import { AlertService } from './alert.service.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { RiskAiContext } from './risk-ai-context.js';
import { RiskSnapshotService } from './risk-snapshot.service.js';
import { RiskTaskReader } from './risk-task.reader.js';
import { RiskController } from './risk.controller.js';
import { RiskRuleController } from './risk-rule.controller.js';

/** Global để cấp TaskRiskReader cho task, assignment, raci và progress mà các module đó không import risk. */
@Global()
@Module({
  imports: [TaskModule, AssignmentModule, CapacityModule],
  controllers: [
    RiskController,
    RiskRuleController,
    AlertController,
    DashboardController,
  ],
  providers: [
    RiskSnapshotService,
    RiskAiContext,
    AlertService,
    DashboardService,
    { provide: TaskRiskReader, useClass: RiskTaskReader },
  ],
  exports: [RiskSnapshotService, RiskAiContext, TaskRiskReader],
})
export class RiskModule {}
