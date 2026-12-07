import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CharacterLength } from '../auth/auth.dto.js';
import { PageQuery } from '../common/pagination.dto.js';
import {
  lowerCase,
  NullableOptional,
  Optional,
  trim,
} from '../task/task.dto.js';
import { ReasonVersionRequest } from './assignment.dto.js';
import { VersionActionRequest } from './open-work.dto.js';

export const WITHDRAWAL_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

/** WithdrawalRequestCreate: expectedVersion là version của assignment. */
export class WithdrawalRequestCreate extends ReasonVersionRequest {}

/** WithdrawalDecisionRequest: expectedVersion là version của withdrawal request; decisionReason tùy chọn. */
export class WithdrawalDecisionRequest extends VersionActionRequest {
  @ApiPropertyOptional({ minLength: 1 })
  @Optional()
  @Transform(trim)
  @IsString({ message: 'decisionReason phải là chuỗi.' })
  @CharacterLength(1, 10000, {
    message: 'decisionReason nếu gửi thì không được để trống.',
  })
  decisionReason?: string;
}

export class WithdrawalRejectRequest extends VersionActionRequest {
  @ApiProperty({ minLength: 1 })
  @Transform(trim)
  @IsString({ message: 'decisionReason phải là chuỗi.' })
  @CharacterLength(1, 10000, { message: 'decisionReason không được để trống.' })
  decisionReason!: string;
}

export class WithdrawalListQuery extends PageQuery {
  @ApiPropertyOptional({ enum: WITHDRAWAL_STATUSES })
  @IsOptional()
  @IsIn(WITHDRAWAL_STATUSES, {
    message: 'status không thuộc danh sách cho phép.',
  })
  status?: WithdrawalStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskId phải có định dạng UUID hợp lệ.' })
  taskId?: string;
}

/** AssignmentReplacementRequest: expectedVersion là version của assignment bị thay. */
export class AssignmentReplacementRequest extends ReasonVersionRequest {
  @ApiProperty({ format: 'uuid' })
  @Transform(lowerCase)
  @IsUUID('all', { message: 'replacementUserId phải là UUID hợp lệ.' })
  replacementUserId!: string;

  /** Bỏ trống thì kế thừa Task Role của assignment cũ; gửi null để bỏ Task Role. */
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @NullableOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskRoleId phải là UUID hợp lệ hoặc null.' })
  taskRoleId?: string | null;
}
