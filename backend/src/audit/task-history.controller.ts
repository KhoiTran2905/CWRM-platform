import { Controller, Get, Param, Query } from '@nestjs/common';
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
import { TaskHistoryService } from './task-history.service.js';

@ApiTags('Audit')
@ApiBearerAuth()
@Controller('tasks/:taskId/history')
export class TaskHistoryController {
  constructor(private readonly history: TaskHistoryService) {}

  @Get()
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskAuditHistory' })
  @ApiOkResponse({ description: 'AuditPage' })
  list(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Query() query: PageQuery,
  ) {
    return this.history.list(
      taskId,
      { userId: account.id, isManager: access.role === 'MANAGER' },
      query,
    );
  }
}
