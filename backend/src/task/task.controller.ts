import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  CurrentUser,
  type AuthenticatedAccount,
} from '../auth/auth.decorators.js';
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import { VersionActionRequest } from '../assignment/open-work.dto.js';
import {
  RequiredPeoplePatchRequest,
  ReturnTaskRequest,
  SubmitReviewRequest,
  TaskCreateRequest,
  TaskListQuery,
  TaskPatchRequest,
} from './task.dto.js';
import { TaskWorkflowService } from './task-workflow.service.js';
import { TaskService } from './task.service.js';

@ApiTags('Task')
@ApiBearerAuth()
@Controller('tasks')
export class TaskController {
  constructor(
    private readonly tasks: TaskService,
    private readonly workflow: TaskWorkflowService,
  ) {}

  @Get()
  @RequirePermission('WORKSPACE_MEMBER', 'workspaceQuery')
  @ApiOperation({
    operationId: 'listTasks',
    summary:
      'riskLevel chưa hỗ trợ: trả 422 FILTER_NOT_AVAILABLE (P-02).',
  })
  @ApiOkResponse({ description: 'TaskPage theo contract' })
  list(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: TaskListQuery,
  ) {
    return this.tasks.list(access, account.id, query);
  }

  /** Không có workspaceId trên URL; service tìm workspace từ teamId trong body và tự kiểm quyền Manager. */
  @Post()
  @ApiOperation({ operationId: 'createTask' })
  @ApiCreatedResponse({ description: 'Task theo contract' })
  create(
    @CurrentUser() account: AuthenticatedAccount,
    @Body() body: TaskCreateRequest,
  ) {
    return this.tasks.create(account.id, body);
  }

  @Get(':taskId')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'getTask' })
  @ApiOkResponse({ description: 'Task theo contract' })
  get(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
  ) {
    return this.tasks.get(taskId, access, account.id);
  }

  @Patch(':taskId')
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'updateTask' })
  @ApiOkResponse({ description: 'Task và version mới' })
  update(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: TaskPatchRequest,
  ) {
    return this.tasks.update(taskId, access, account.id, body);
  }

  @Patch(':taskId/required-people')
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'updateTaskRequiredPeople' })
  @ApiOkResponse({ description: 'Task đã cập nhật' })
  updateRequiredPeople(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: RequiredPeoplePatchRequest,
  ) {
    return this.tasks.updateRequiredPeople(taskId, access, account.id, body);
  }

  /** Guard chỉ kiểm TASK_ACCESS; service kiểm Manager hoặc R Accepted còn hiệu lực (TASK_RESPONSIBLE). */
  @Post(':taskId/start')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'startTask' })
  @ApiOkResponse({ description: 'Task IN_PROGRESS' })
  start(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.workflow.start(taskId, access, account.id, body);
  }

  /** TASK_RESPONSIBLE kiểm ở service. */
  @Post(':taskId/submit-review')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'submitTaskForReview' })
  @ApiOkResponse({ description: 'Task REVIEW' })
  submitReview(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: SubmitReviewRequest,
  ) {
    return this.workflow.submitReview(taskId, access, account.id, body);
  }

  /** TASK_ACCOUNTABLE kiểm ở service. */
  @Post(':taskId/approve')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'approveTaskResult' })
  @ApiOkResponse({ description: 'Task DONE' })
  approve(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.workflow.approve(taskId, access, account.id, body);
  }

  /** TASK_ACCOUNTABLE kiểm ở service. */
  @Post(':taskId/return')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'returnTaskForRework' })
  @ApiOkResponse({ description: 'Task IN_PROGRESS' })
  returnForRework(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: ReturnTaskRequest,
  ) {
    return this.workflow.returnForRework(taskId, access, account.id, body);
  }
}
