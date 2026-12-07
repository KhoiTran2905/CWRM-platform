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
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import { VersionActionRequest } from './open-work.dto.js';
import {
  WithdrawalDecisionRequest,
  WithdrawalListQuery,
  WithdrawalRejectRequest,
  WithdrawalRequestCreate,
} from './withdrawal.dto.js';
import { WithdrawalService } from './withdrawal.service.js';

@ApiTags('Assignment')
@ApiBearerAuth()
@Controller()
export class WithdrawalController {
  constructor(private readonly withdrawals: WithdrawalService) {}

  /** Guard chỉ kiểm membership workspace; service kiểm đúng chủ assignment (ASSIGNMENT_OWNER). */
  @Post('assignments/:assignmentId/withdrawal-requests')
  @RequirePermission('WORKSPACE_MEMBER', 'assignment')
  @ApiOperation({ operationId: 'requestAssignmentWithdrawal' })
  @ApiCreatedResponse({ description: 'Withdrawal request PENDING' })
  create(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: WithdrawalRequestCreate,
  ) {
    return this.withdrawals.create(assignmentId, account.id, body);
  }

  @Get('workspaces/:workspaceId/withdrawal-requests')
  @RequirePermission('WORKSPACE_MANAGER', 'workspace')
  @ApiOperation({ operationId: 'listWorkspaceWithdrawalRequests' })
  @ApiOkResponse({ description: 'WithdrawalRequestPage theo contract' })
  list(
    @CurrentWorkspace() access: WorkspaceAccess,
    @Query() query: WithdrawalListQuery,
  ) {
    return this.withdrawals.list(access.workspaceId, query);
  }

  /** Guard chỉ kiểm membership workspace; service kiểm đúng chủ assignment (SELF). */
  @Post('withdrawal-requests/:requestId/cancel')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MEMBER', 'withdrawalRequest')
  @ApiOperation({ operationId: 'cancelWithdrawalRequest' })
  @ApiOkResponse({ description: 'Withdrawal request CANCELLED' })
  cancel(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.withdrawals.cancel(requestId, account.id, body);
  }

  @Post('withdrawal-requests/:requestId/approve')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'withdrawalRequest')
  @ApiOperation({ operationId: 'approveWithdrawalRequest' })
  @ApiOkResponse({
    description: 'Withdrawal request APPROVED và assignment kết thúc',
  })
  approve(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
    @Body() body: WithdrawalDecisionRequest,
  ) {
    return this.withdrawals.approve(requestId, account.id, body);
  }

  @Post('withdrawal-requests/:requestId/reject')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'withdrawalRequest')
  @ApiOperation({ operationId: 'rejectWithdrawalRequest' })
  @ApiOkResponse({ description: 'Withdrawal request REJECTED' })
  reject(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('requestId') requestId: string,
    @Body() body: WithdrawalRejectRequest,
  ) {
    return this.withdrawals.reject(requestId, account.id, body);
  }
}
