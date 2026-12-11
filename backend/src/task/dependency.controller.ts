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
  ApiNoContentResponse,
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
  DependencyCreateRequest,
  ReasonRequest,
} from '../progress/progress.dto.js';
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import { DependencyService } from './dependency.service.js';

@ApiTags('Task')
@ApiBearerAuth()
@Controller()
export class DependencyController {
  constructor(private readonly dependencies: DependencyService) {}

  @Get('tasks/:taskId/dependencies')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskDependencies' })
  @ApiOkResponse({ description: 'DependencyPage' })
  list(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.dependencies.list(taskId, query);
  }

  @Post('tasks/:taskId/dependencies')
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'addTaskDependency' })
  @ApiCreatedResponse({ description: 'TaskDependency' })
  add(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: DependencyCreateRequest,
  ) {
    return this.dependencies.add(taskId, access, account.id, body);
  }

  @Post('dependencies/:dependencyId/remove')
  @HttpCode(204)
  @RequirePermission('WORKSPACE_MANAGER', 'dependency')
  @ApiOperation({ operationId: 'removeTaskDependency' })
  @ApiNoContentResponse()
  async remove(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('dependencyId') dependencyId: string,
    @Body() body: ReasonRequest,
  ): Promise<void> {
    await this.dependencies.remove(dependencyId, account.id, body);
  }
}
