import { Module } from '@nestjs/common';
import { RaciController } from './raci.controller.js';
import { RaciService } from './raci.service.js';

@Module({
  controllers: [RaciController],
  providers: [RaciService],
})
export class RaciModule {}
