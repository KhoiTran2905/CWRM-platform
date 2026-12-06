import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, NotContains } from 'class-validator';
import { CharacterLength } from '../auth/auth.dto.js';

export class AiMessageCreateRequest {
  @ApiProperty({ minLength: 1, maxLength: 2000 })
  @IsString()
  @CharacterLength(1, 2000, {
    message: 'content phải dài từ 1 đến 2000 ký tự.',
  })
  @NotContains('\u0000', { message: 'content chứa ký tự không hợp lệ.' })
  content!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  clientMessageId!: string;
}
