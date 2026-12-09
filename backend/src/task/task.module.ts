import { Module } from '@nestjs/common';
import { MilestoneController } from './milestone.controller.js';
import { MilestoneService } from './milestone.service.js';
import { TaskWorkflowService } from './task-workflow.service.js';
import { TaskController } from './task.controller.js';
import { TaskService } from './task.service.js';

@Module({
  controllers: [TaskController, MilestoneController],
  providers: [TaskService, TaskWorkflowService, MilestoneService],
})
export class TaskModule {}
