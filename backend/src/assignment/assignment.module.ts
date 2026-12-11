import { Module } from '@nestjs/common';
import { AssignmentController } from './assignment.controller.js';
import { AssignmentService } from './assignment.service.js';
import { OpenWorkController } from './open-work.controller.js';
import { OpenWorkService } from './open-work.service.js';
import { WithdrawalController } from './withdrawal.controller.js';
import { WithdrawalService } from './withdrawal.service.js';

/** Export AssignmentService để module ai (CWRM-46) bind AI_ASSIGNMENT_ACCESS bằng isActiveResponsible. */
@Module({
  controllers: [AssignmentController, OpenWorkController, WithdrawalController],
  providers: [AssignmentService, OpenWorkService, WithdrawalService],
  exports: [AssignmentService, OpenWorkService],
})
export class AssignmentModule {}
