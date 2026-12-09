import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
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
import { RiskSnapshotService } from './risk-snapshot.service.js';

const viewerOf = (access: WorkspaceAccess, account: AuthenticatedAccount) => ({
  userId: account.id,
  isManager: access.role === 'MANAGER',
});

@ApiTags('Risk')
@ApiBearerAuth()
@Controller('tasks/:taskId/risk-snapshots')
export class RiskController {
  constructor(private readonly snapshots: RiskSnapshotService) {}

  @Get('current')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'getCurrentTaskRisk' })
  @ApiOkResponse({ description: 'CurrentRisk' })
  current(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
  ) {
    return this.snapshots.getCurrent(
      taskId,
      access.workspaceId,
      viewerOf(access, account),
    );
  }

  @Get()
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskRiskSnapshots' })
  @ApiOkResponse({ description: 'RiskSnapshotPage' })
  history(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Query() query: PageQuery,
  ) {
    return this.snapshots.listHistory(taskId, viewerOf(access, account), query);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'evaluateTaskRisk' })
  @ApiOkResponse({ description: 'RiskEvaluationResult' })
  evaluate(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
  ) {
    return this.snapshots.evaluateManual(
      taskId,
      access.workspaceId,
      viewerOf(access, account),
    );
  }
}
