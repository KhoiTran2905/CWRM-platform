import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CharacterLength } from '../auth/auth.dto.js';
import { PageQuery } from '../common/pagination.dto.js';
import {
  lowerCase,
  NullableOptional,
  Optional,
  trim,
} from '../task/task.dto.js';

export const REQUEST_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** VersionActionRequest và OpenWorkApprovalRequest: expectedVersion là version của task. */
export class VersionActionRequest {
  @ApiProperty({ minimum: 1 })
  @IsInt({ message: 'expectedVersion phải là số nguyên.' })
  @Min(1, { message: 'expectedVersion phải từ 1 trở lên.' })
  expectedVersion!: number;
}

export class OpenWorkRequestCreate extends VersionActionRequest {
  @ApiPropertyOptional({ maxLength: 1000 })
  @Optional()
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(0, 1000, {
    message: 'reason không được vượt quá 1000 ký tự.',
  })
  reason?: string;
}

export class OpenWorkApprovalRequest extends VersionActionRequest {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @NullableOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskRoleId phải là UUID hợp lệ hoặc null.' })
  taskRoleId?: string | null;
}

export class RejectRequest {
  @ApiProperty({ minLength: 1 })
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(1, 10000, { message: 'reason không được để trống.' })
  reason!: string;
}

class RequestStatusQuery extends PageQuery {
  @ApiPropertyOptional({ enum: REQUEST_STATUSES })
  @IsOptional()
  @IsIn(REQUEST_STATUSES, { message: 'status không thuộc danh sách cho phép.' })
  status?: RequestStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskId phải có định dạng UUID hợp lệ.' })
  taskId?: string;
}

export class MyRequestListQuery extends RequestStatusQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'workspaceId phải có định dạng UUID hợp lệ.' })
  workspaceId?: string;
}

export class WorkspaceRequestListQuery extends RequestStatusQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'teamId phải có định dạng UUID hợp lệ.' })
  teamId?: string;
}
