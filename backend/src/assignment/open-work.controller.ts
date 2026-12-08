import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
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
  MyRequestListQuery,
  OpenWorkApprovalRequest,
  OpenWorkRequestCreate,
  RejectRequest,
  VersionActionRequest,
  WorkspaceRequestListQuery,
} from './open-work.dto.js';
import { OpenWorkService } from './open-work.service.js';

@ApiTags('Assignment')
@ApiBearerAuth()
@Controller()
export class OpenWorkController {
  constructor(private readonly openWork: OpenWorkService) {}

  @Post('tasks/:taskId/open-work/open')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'openWorkRegistration' })
  @ApiOkResponse({ description: 'Task đăng ký mở' })
  open(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.openWork.open(taskId, access, account.id, body);
  }

  @Post('tasks/:taskId/open-work/close')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'closeOpenWorkRegistration' })
  @ApiOkResponse({ description: 'Task đăng ký đóng' })
  close(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.openWork.close(taskId, access, account.id, body);
  }

  @Get('tasks/:taskId/open-work/eligibility')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'checkOpenWorkEligibility' })
  @ApiOkResponse({ description: 'Eligibility' })
  eligibility(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
  ) {
    return this.openWork.eligibility(taskId, access, account.id);
  }

  @Get('tasks/:taskId/open-work/requests')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listOpenWorkRequests' })
  @ApiOkResponse({ description: 'RequestPage theo contract' })
  listForTask(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Query() query: PageQuery,
  ) {
    return this.openWork.listForTask(taskId, access, account.id, query);
  }

  /** TASK_ACCESS ở guard; service kiểm caller là thành viên ACTIVE của team (SELF). */
  @Post('tasks/:taskId/open-work/requests')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'createOpenWorkRequest' })
  @ApiCreatedResponse({ description: 'Request PENDING' })
  apply(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: OpenWorkRequestCreate,
  ) {
    return this.openWork.apply(taskId, account.id, body);
  }

  @Get('open-work-requests')
  @ApiOperation({ operationId: 'listMyOpenWorkRequests' })
  @ApiOkResponse({ description: 'RequestPage theo contract' })
  listMine(
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: MyRequestListQuery,
  ) {
    return this.openWork.listMine(account.id, query);
  }

  @Get('workspaces/:workspaceId/open-work-requests')
  @RequirePermission('WORKSPACE_MANAGER')
  @ApiOperation({ operationId: 'listWorkspaceOpenWorkRequests' })
  @ApiOkResponse({ description: 'RequestPage theo contract' })
  listForWorkspace(
    @CurrentWorkspace() access: WorkspaceAccess,
    @Query() query: WorkspaceRequestListQuery,
  ) {
    return this.openWork.listForWorkspace(access.workspaceId, query);
  }

  @Post('open-work-requests/:requestId/withdraw')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MEMBER', 'openWorkRequest')
  @ApiOperation({ operationId: 'withdrawOpenWorkRequest' })
  @ApiOkResponse({ description: 'Request WITHDRAWN' })
  withdraw(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
  ) {
    return this.openWork.withdraw(requestId, account.id);
  }

  @Post('open-work-requests/:requestId/approve')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'openWorkRequest')
  @ApiOperation({ operationId: 'approveOpenWorkRequest' })
  @ApiOkResponse({ description: 'Request APPROVED và assignment ACCEPTED' })
  approve(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
    @Body() body: OpenWorkApprovalRequest,
  ) {
    return this.openWork.approve(requestId, access, account.id, body);
  }

  @Post('open-work-requests/:requestId/reject')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'openWorkRequest')
  @ApiOperation({ operationId: 'rejectOpenWorkRequest' })
  @ApiOkResponse({ description: 'Request REJECTED' })
  reject(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
    @Body() body: RejectRequest,
  ) {
    return this.openWork.reject(requestId, account.id, body);
  }
}
