import { Module } from '@nestjs/common';
import { AssignmentModule } from '../assignment/assignment.module.js';
import { AssignmentService } from '../assignment/assignment.service.js';
import {
  AI_ASSIGNMENT_ACCESS,
  AI_CONTEXT,
  type AiContextPort,
} from './ai-context.port.js';
import { AiController } from './ai.controller.js';
import { AI_PROVIDER, type RiskChatProvider } from './ai-provider.port.js';
import { AiRetentionService } from './ai-retention.service.js';
import { AiService } from './ai.service.js';

@Module({
  imports: [AssignmentModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiRetentionService,
    {
      provide: AI_ASSIGNMENT_ACCESS,
      useExisting: AssignmentService,
    },
    // Risk Context remains unavailable until CWRM-53 supplies the adapter.
    {
      provide: AI_CONTEXT,
      useValue: {
        readCurrent: async () => null,
        readVisibleKeys: async () => [],
      } satisfies AiContextPort,
    },
    {
      provide: AI_PROVIDER,
      useValue: {
        generate: async () => ({
          ok: false,
          errorCode: 'AI_PROVIDER_ERROR',
          retryable: false,
        }),
      } satisfies RiskChatProvider,
    },
  ],
})
export class AiModule {}
