import { Module } from '@nestjs/common';
import { RiskModule } from '../risk/risk.module.js';
import { RiskAiContext } from '../risk/risk-ai-context.js';
import { AssignmentModule } from '../assignment/assignment.module.js';
import { AssignmentService } from '../assignment/assignment.service.js';
import { AI_ASSIGNMENT_ACCESS, AI_CONTEXT } from './ai-context.port.js';
import { AiController } from './ai.controller.js';
import { AI_PROVIDER } from './ai-provider.port.js';
import { GeminiRiskChatProvider } from './gemini-risk-chat-provider.js';
import { AiRetentionService } from './ai-retention.service.js';
import { AiService } from './ai.service.js';

@Module({
  imports: [AssignmentModule, RiskModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiRetentionService,
    {
      provide: AI_ASSIGNMENT_ACCESS,
      useExisting: AssignmentService,
    },
    { provide: AI_CONTEXT, useExisting: RiskAiContext },
    {
      provide: AI_PROVIDER,
      useFactory: () =>
        new GeminiRiskChatProvider({
          apiKey: process.env.GEMINI_API_KEY,
          model: process.env.GEMINI_MODEL,
        }),
    },
  ],
})
export class AiModule {}
