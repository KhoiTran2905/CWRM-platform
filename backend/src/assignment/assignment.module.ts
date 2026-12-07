import { Module } from '@nestjs/common';
import { AssignmentController } from './assignment.controller.js';
import { AssignmentService } from './assignment.service.js';

/** Export AssignmentService để module ai (CWRM-46) bind AI_ASSIGNMENT_ACCESS bằng isActiveResponsible. */
@Module({
  controllers: [AssignmentController],
  providers: [AssignmentService],
  exports: [AssignmentService],
})
export class AssignmentModule {}
