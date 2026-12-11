import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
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
import { VersionActionRequest } from '../assignment/open-work.dto.js';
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
  ChecklistItemCreateRequest,
  ChecklistItemPatchRequest,
  RaciContactsRequest,
  TransferAccountabilityRequest,
} from './raci.dto.js';
import { RaciService } from './raci.service.js';

/** Thao tác ASSIGNMENT_OWNER: guard kiểm TASK_ACCESS (ngoài team thì 404), service kiểm đúng chủ R. */
@ApiTags('RACI')
@ApiBearerAuth()
@Controller()
export class RaciController {
  constructor(private readonly raci: RaciService) {}

  @Get('tasks/:taskId/raci')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'getTaskRaci' })
  @ApiOkResponse({ description: 'RaciView' })
  get(@Param('taskId') taskId: string) {
    return this.raci.getRaci(taskId);
  }

  @Put('tasks/:taskId/raci/contacts')
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'setTaskRaciContacts' })
  @ApiOkResponse({ description: 'RaciView' })
  setContacts(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: RaciContactsRequest,
  ) {
    return this.raci.setContacts(taskId, account.id, body);
  }

  @Post('tasks/:taskId/accountable')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'transferAccountability' })
  @ApiOkResponse({ description: 'RaciView' })
  transfer(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: TransferAccountabilityRequest,
  ) {
    return this.raci.transferAccountability(taskId, account.id, body);
  }

  @Get('tasks/:taskId/checklists')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskChecklists' })
  @ApiOkResponse({ description: 'ChecklistGroupPage' })
  listChecklists(@Param('taskId') taskId: string, @Query() query: PageQuery) {
    return this.raci.listChecklists(taskId, query);
  }

  @Post('assignments/:assignmentId/checklist-items')
  @RequirePermission('TASK_ACCESS', 'assignment')
  @ApiOperation({ operationId: 'createChecklistItem' })
  @ApiCreatedResponse({ description: 'ChecklistItem' })
  createItem(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: ChecklistItemCreateRequest,
  ) {
    return this.raci.createChecklistItem(assignmentId, account.id, body);
  }

  @Patch('checklist-items/:itemId')
  @RequirePermission('TASK_ACCESS', 'checklistItem')
  @ApiOperation({ operationId: 'updateChecklistItem' })
  @ApiOkResponse({ description: 'ChecklistItem' })
  updateItem(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('itemId') itemId: string,
    @Body() body: ChecklistItemPatchRequest,
  ) {
    return this.raci.updateChecklistItem(itemId, account.id, body);
  }

  @Delete('checklist-items/:itemId')
  @HttpCode(204)
  @RequirePermission('TASK_ACCESS', 'checklistItem')
  @ApiOperation({ operationId: 'deleteChecklistItem' })
  @ApiNoContentResponse()
  async deleteItem(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('itemId') itemId: string,
    @Body() body: VersionActionRequest,
  ): Promise<void> {
    await this.raci.deleteChecklistItem(itemId, account.id, body);
  }

  @Post('assignments/:assignmentId/confirm')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'assignment')
  @ApiOperation({ operationId: 'confirmAssignmentWork' })
  @ApiOkResponse({ description: 'AssignmentConfirmationResult' })
  confirm(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.raci.confirm(assignmentId, access, account.id, body);
  }

  @Post('assignments/:assignmentId/unconfirm')
  @HttpCode(200)
  @RequirePermission('TASK_ACCESS', 'assignment')
  @ApiOperation({ operationId: 'unconfirmAssignmentWork' })
  @ApiOkResponse({ description: 'AssignmentConfirmationResult' })
  unconfirm(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: VersionActionRequest,
  ) {
    return this.raci.unconfirm(assignmentId, access, account.id, body);
  }
}
