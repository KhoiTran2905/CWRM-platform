import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { RequirePermission } from '../workspace/workspace.decorators.js';
import {
  MilestoneConfirmRequest,
  MilestoneCreateRequest,
  MilestonePatchRequest,
} from './milestone.dto.js';
import { MilestoneService } from './milestone.service.js';

@ApiTags('Task')
@ApiBearerAuth()
@Controller()
export class MilestoneController {
  constructor(private readonly milestones: MilestoneService) {}

  @Get('teams/:teamId/milestones')
  @RequirePermission('TEAM_ACCESS', 'team')
  @ApiOperation({ operationId: 'listMilestones' })
  @ApiOkResponse({ description: 'MilestonePage theo contract' })
  list(@Param('teamId') teamId: string, @Query() query: PageQuery) {
    return this.milestones.list(teamId, query);
  }

  @Post('teams/:teamId/milestones')
  @RequirePermission('WORKSPACE_MANAGER', 'team')
  @ApiOperation({ operationId: 'createMilestone' })
  @ApiCreatedResponse({ description: 'Milestone theo contract' })
  create(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('teamId') teamId: string,
    @Body() body: MilestoneCreateRequest,
  ) {
    return this.milestones.create(teamId, account.id, body);
  }

  @Patch('milestones/:milestoneId')
  @RequirePermission('WORKSPACE_MANAGER', 'milestone')
  @ApiOperation({ operationId: 'updateMilestone' })
  @ApiOkResponse({ description: 'Milestone đã sửa' })
  update(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('milestoneId') milestoneId: string,
    @Body() body: MilestonePatchRequest,
  ) {
    return this.milestones.update(milestoneId, account.id, body);
  }

  @Post('milestones/:milestoneId/confirm-completion')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('WORKSPACE_MANAGER', 'milestone')
  @ApiOperation({ operationId: 'confirmMilestoneCompletion' })
  @ApiOkResponse({ description: 'Milestone COMPLETED' })
  confirm(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('milestoneId') milestoneId: string,
    @Body() body: MilestoneConfirmRequest,
  ) {
    return this.milestones.confirm(milestoneId, account.id, body);
  }
}
