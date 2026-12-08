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
import { PageQuery } from '../common/pagination.dto.js';
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import {
  BlockerCreateRequest,
  CommentCreateRequest,
  EffortAllocationRequest,
  ManagerInterventionRequest,
  ProgressUpdateRequest,
  RemainingEffortRequest,
  ResolveBlockerRequest,
  TaskBlockRequest,
  TaskUnblockRequest,
  WorkUpdateCreateRequest,
} from './progress.dto.js';
import { ProgressService } from './progress.service.js';

/**
 * Quyền hợp (Manager hoặc R, chủ R hoặc A): guard kiểm TASK_ACCESS (ngoài team thì 404), service kiểm điều kiện còn lại.
 */
@ApiTags('Progress')
@ApiBearerAuth()
@Controller()
export class ProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('tasks/:taskId/progress-updates')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listProgressUpdates' })
  @ApiOkResponse({ description: 'ProgressUpdatePage' })
  listProgress(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.progress.listProgressUpdates(taskId, query);
  }

  @Post('tasks/:taskId/progress-updates')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'createProgressUpdate' })
  @ApiCreatedResponse({ description: 'ProgressUpdateResult' })
  createProgress(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: ProgressUpdateRequest,
  ) {
    return this.progress.createProgressUpdate(taskId, access, account.id, body);
  }

  @Post('tasks/:taskId/management-interventions')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'createManagerIntervention' })
  @ApiOkResponse({ description: 'ManagerInterventionResult' })
  intervene(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: ManagerInterventionRequest,
  ) {
    return this.progress.createIntervention(taskId, access, account.id, body);
  }

  @Patch('assignments/:assignmentId/effort-allocation')
  @RequirePermission('WORKSPACE_MANAGER', 'assignment')
  @ApiOperation({ operationId: 'allocateAssignmentEffort' })
  @ApiOkResponse({ description: 'Assignment' })
  allocate(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: EffortAllocationRequest,
  ) {
    return this.progress.allocateEffort(assignmentId, account.id, body);
  }

  @Patch('assignments/:assignmentId/remaining-effort')
  @RequirePermission('TASK_ACCESS', 'assignment')
  @ApiOperation({ operationId: 'updateAssignmentRemainingEffort' })
  @ApiOkResponse({ description: 'Assignment' })
  remaining(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: RemainingEffortRequest,
  ) {
    return this.progress.updateRemainingEffort(
      assignmentId,
      access,
      account.id,
      body,
    );
  }

  @Get('tasks/:taskId/blockers')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listBlockers' })
  @ApiOkResponse({ description: 'BlockerPage' })
  listBlockers(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.progress.listBlockers(taskId, query);
  }

  @Post('tasks/:taskId/blockers')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'createBlocker' })
  @ApiCreatedResponse({ description: 'BlockerResult' })
  createBlocker(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: BlockerCreateRequest,
  ) {
    return this.progress.createBlocker(taskId, access, account.id, body);
  }

  @Post('blockers/:blockerId/resolve')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'blocker')
  @ApiOperation({ operationId: 'resolveBlocker' })
  @ApiOkResponse({ description: 'BlockerResult' })
  resolveBlocker(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('blockerId') blockerId: string,
    @Body() body: ResolveBlockerRequest,
  ) {
    return this.progress.resolveBlocker(blockerId, access, account.id, body);
  }

  @Post('tasks/:taskId/block')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'blockTask' })
  @ApiOkResponse({ description: 'Task' })
  block(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: TaskBlockRequest,
  ) {
    return this.progress.block(taskId, access, account.id, body);
  }

  @Post('tasks/:taskId/unblock')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'unblockTask' })
  @ApiOkResponse({ description: 'Task' })
  unblock(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: TaskUnblockRequest,
  ) {
    return this.progress.unblock(taskId, access, account.id, body);
  }

  @Get('tasks/:taskId/comments')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskComments' })
  @ApiOkResponse({ description: 'CommentPage' })
  listComments(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.progress.listComments(taskId, query);
  }

  @Post('tasks/:taskId/comments')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'createTaskComment' })
  @ApiCreatedResponse({ description: 'TaskComment' })
  createComment(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: CommentCreateRequest,
  ) {
    return this.progress.createComment(taskId, account.id, body);
  }

  @Get('tasks/:taskId/work-updates')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listWorkUpdates' })
  @ApiOkResponse({ description: 'WorkUpdatePage' })
  listWorkUpdates(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.progress.listWorkUpdates(taskId, query);
  }

  @Post('tasks/:taskId/work-updates')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'createWorkUpdate' })
  @ApiCreatedResponse({ description: 'WorkUpdate' })
  createWorkUpdate(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: WorkUpdateCreateRequest,
  ) {
    return this.progress.createWorkUpdate(taskId, access, account.id, body);
  }
}
