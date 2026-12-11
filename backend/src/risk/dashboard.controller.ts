import { Controller, Get, Query } from '@nestjs/common';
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
import { TaskListQuery } from '../task/task.dto.js';
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import { MyWorkQuery } from './dashboard.dto.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('manager')
  @RequirePermission('WORKSPACE_MANAGER', 'workspaceQuery')
  @ApiOperation({ operationId: 'getManagerDashboard' })
  @ApiOkResponse({ description: 'Dashboard' })
  manager(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: TaskListQuery,
  ) {
    return this.dashboard.manager(access, account.id, query);
  }

  @Get('my-work')
  @RequirePermission('WORKSPACE_MEMBER', 'workspaceQuery')
  @ApiOperation({ operationId: 'getMyWorkDashboard' })
  @ApiOkResponse({ description: 'MyWorkDashboard' })
  myWork(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: MyWorkQuery,
  ) {
    return this.dashboard.myWork(access, account.id, query);
  }
}
