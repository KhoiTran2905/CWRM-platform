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
import {
  CurrentWorkspace,
  RequirePermission,
  type WorkspaceAccess,
} from '../workspace/workspace.decorators.js';
import {
  AssignmentListQuery,
  AssignmentResponseRequest,
  DirectAssignmentCreateRequest,
  MyAssignmentListQuery,
  ReasonVersionRequest,
  TaskRolePatchRequest,
} from './assignment.dto.js';
import { AssignmentService } from './assignment.service.js';
import { AssignmentReplacementRequest } from './withdrawal.dto.js';

@ApiTags('Assignment')
@ApiBearerAuth()
@Controller()
export class AssignmentController {
  constructor(private readonly assignments: AssignmentService) {}

  /** SELF: không có workspace trên URL; chỉ trả assignment của người gọi. */
  @Get('assignments')
  @ApiOperation({ operationId: 'listMyAssignments' })
  @ApiOkResponse({ description: 'AssignmentPage theo contract' })
  listMine(
    @CurrentUser() account: AuthenticatedAccount,
    @Query() query: MyAssignmentListQuery,
  ) {
    return this.assignments.listMine(account.id, query);
  }

  @Get('tasks/:taskId/assignments')
  @RequirePermission('TASK_ACCESS', 'task')
  @ApiOperation({ operationId: 'listTaskAssignments' })
  @ApiOkResponse({ description: 'AssignmentPage theo contract' })
  listForTask(
    @Param('taskId') taskId: string,
    @Query() query: AssignmentListQuery,
  ) {
    return this.assignments.listForTask(taskId, query);
  }

  @Post('tasks/:taskId/direct-assignments')
  @RequirePermission('WORKSPACE_MANAGER', 'task')
  @ApiOperation({ operationId: 'createDirectAssignments' })
  @ApiCreatedResponse({ description: 'Các assignment PENDING_ACCEPTANCE' })
  createDirect(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('taskId') taskId: string,
    @Body() body: DirectAssignmentCreateRequest,
  ) {
    return this.assignments.createDirect(taskId, access, account.id, body);
  }

  /** Guard chỉ kiểm membership workspace; service kiểm đúng người nhận (SELF). */
  @Post('assignments/:assignmentId/respond')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MEMBER', 'assignment')
  @ApiOperation({ operationId: 'respondToDirectAssignment' })
  @ApiOkResponse({ description: 'Assignment status đã đổi' })
  respond(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: AssignmentResponseRequest,
  ) {
    return this.assignments.respond(assignmentId, account.id, body);
  }

  @Post('assignments/:assignmentId/manager-end')
  @HttpCode(200)
  @RequirePermission('WORKSPACE_MANAGER', 'assignment')
  @ApiOperation({ operationId: 'managerEndAssignment' })
  @ApiOkResponse({ description: 'Assignment đã đóng/kết thúc' })
  managerEnd(
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: ReasonVersionRequest,
  ) {
    return this.assignments.managerEnd(assignmentId, account.id, body);
  }

  @Post('assignments/:assignmentId/replacements')
  @RequirePermission('WORKSPACE_MANAGER', 'assignment')
  @ApiOperation({ operationId: 'createAssignmentReplacement' })
  @ApiCreatedResponse({
    description: 'Assignment replacement PENDING_ACCEPTANCE',
  })
  createReplacement(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: AssignmentReplacementRequest,
  ) {
    return this.assignments.createReplacement(
      assignmentId,
      access,
      account.id,
      body,
    );
  }

  @Patch('assignments/:assignmentId/task-role')
  @RequirePermission('WORKSPACE_MANAGER', 'assignment')
  @ApiOperation({ operationId: 'updateAssignmentTaskRole' })
  @ApiOkResponse({ description: 'Assignment mới' })
  updateTaskRole(
    @CurrentWorkspace() access: WorkspaceAccess,
    @CurrentUser() account: AuthenticatedAccount,
    @Param('assignmentId') assignmentId: string,
    @Body() body: TaskRolePatchRequest,
  ) {
    return this.assignments.updateTaskRole(
      assignmentId,
      access,
      account.id,
      body,
    );
  }
}
