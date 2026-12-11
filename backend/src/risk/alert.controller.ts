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
import { UuidParamPipe } from '../common/uuid.pipe.js';
import { AlertListQuery } from './alert.dto.js';
import { AlertService } from './alert.service.js';

/** Quyền SELF: không qua WorkspacePermissionGuard; service lọc theo người nhận và quyền hiện tại. */
@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('alerts')
export class AlertController {
  constructor(private readonly alerts: AlertService) {}

  @Get()
  @ApiOperation({ operationId: 'listMyAlerts' })
  @ApiOkResponse({ description: 'AlertPage' })
  list(
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: AlertListQuery,
  ) {
    return this.alerts.list(account.id, query);
  }

  @Post(':alertId/read')
  @HttpCode(200)
  @ApiOperation({ operationId: 'markAlertRead' })
  @ApiOkResponse({ description: 'AlertRecipient' })
  read(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('alertId', new UuidParamPipe('alertId')) alertId: string,
  ) {
    return this.alerts.markRead(alertId, account.id);
  }
}
