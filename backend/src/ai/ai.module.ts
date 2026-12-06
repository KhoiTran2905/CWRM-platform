import { Module } from '@nestjs/common';
import {
  AI_ASSIGNMENT_ACCESS,
  AI_CONTEXT,
  type AiAssignmentAccessPort,
  type AiContextPort,
} from './ai-context.port.js';
import { AiController } from './ai.controller.js';
import { AI_PROVIDER, type RiskChatProvider } from './ai-provider.port.js';
import { AiRetentionService } from './ai-retention.service.js';
import { AiService } from './ai.service.js';

@Module({
  controllers: [AiController],
  providers: [
    AiService,
    AiRetentionService,
    // CWRM-44 and CWRM-53 supply the database-backed ports.
    {
      provide: AI_ASSIGNMENT_ACCESS,
      useValue: {
        isActiveResponsible: async () => false,
      } satisfies AiAssignmentAccessPort,
    },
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
