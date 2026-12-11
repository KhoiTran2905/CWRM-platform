import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  type AuthenticatedAccount,
} from '../auth/auth.decorators.js';
import { RequirePermission } from '../workspace/workspace.decorators.js';
import { AiMessageCreateRequest } from './ai.dto.js';
import { AiService } from './ai.service.js';

@ApiTags('AI')
@ApiBearerAuth()
@Controller('tasks/:taskId/ai-thread')
// The workspace guard enforces task visibility. AiService checks AI_CHAT_ACCESS
// transactionally, including active responsibility for Members.
@RequirePermission('TASK_ACCESS', 'task')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get()
  @ApiOperation({ operationId: 'getMyTaskAIThread' })
  get(
    @Param('taskId') taskId: string,
    @CurrentUser() user: AuthenticatedAccount,
  ) {
    return this.ai.get(taskId, user.id);
  }

  @Post('messages')
  @HttpCode(200)
  @ApiOperation({ operationId: 'sendTaskAIMessage' })
  send(
    @Param('taskId') taskId: string,
    @CurrentUser() user: AuthenticatedAccount,
    @Body() body: AiMessageCreateRequest,
  ) {
    return this.ai.send(taskId, user.id, body);
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteMyTaskAIThread' })
  delete(
    @Param('taskId') taskId: string,
    @CurrentUser() user: AuthenticatedAccount,
  ) {
    return this.ai.delete(taskId, user.id);
  }
}
