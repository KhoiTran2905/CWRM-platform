import { Module } from '@nestjs/common';
import { DependencyController } from './dependency.controller.js';
import { DependencyService } from './dependency.service.js';
import { MilestoneController } from './milestone.controller.js';
import { MilestoneService } from './milestone.service.js';
import { TaskWorkflowService } from './task-workflow.service.js';
import { TaskController } from './task.controller.js';
import { TaskService } from './task.service.js';

@Module({
  controllers: [TaskController, MilestoneController, DependencyController],
  providers: [
    TaskService,
    TaskWorkflowService,
    MilestoneService,
    DependencyService,
  ],
  exports: [TaskService],
})
export class TaskModule {}
