import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { VersionActionRequest } from '../assignment/open-work.dto.js';
import { CharacterLength } from '../auth/auth.dto.js';
import {
  EFFORT_RULE,
  lowerCase,
  MAX_EFFORT_HOURS,
  Optional,
  trim,
} from '../task/task.dto.js';

/** Bắt buộc có khóa trong body nhưng cho phép null (estimateHours, remainingEffortHours). */
const NotNull = () => ValidateIf((_object, value) => value !== null);

function EffortHours(field: string): PropertyDecorator {
  return (target, key) => {
    IsNumber(EFFORT_RULE, {
      message: `${field} phải là số, tối đa 2 chữ số thập phân.`,
    })(target, key);
    Min(0, { message: `${field} không được âm.` })(target, key);
    Max(MAX_EFFORT_HOURS, {
      message: `${field} không được vượt quá ${MAX_EFFORT_HOURS}.`,
    })(target, key);
  };
}

function RequiredText(field: string, max: number): PropertyDecorator {
  return (target, key) => {
    Transform(trim)(target, key);
    IsString({ message: `${field} phải là chuỗi.` })(target, key);
    CharacterLength(1, max, {
      message: `${field} không được để trống và tối đa ${max} ký tự.`,
    })(target, key);
  };
}

/** expectedVersion là version của task. */
export class ProgressUpdateRequest extends VersionActionRequest {
  @ApiProperty({ minimum: 0, maximum: 100 })
  @IsInt({ message: 'progress phải là số nguyên.' })
  @Min(0, { message: 'progress phải từ 0 đến 100.' })
  @Max(100, { message: 'progress phải từ 0 đến 100.' })
  progress!: number;

  @ApiPropertyOptional({ maxLength: 2000 })
  @Optional()
  @Transform(trim)
  @IsString({ message: 'note phải là chuỗi.' })
  @CharacterLength(0, 2000, { message: 'note tối đa 2000 ký tự.' })
  note?: string;
}

/** Gửi ít nhất một trong progress, effortActualHours; service kiểm điều kiện này. */
export class ManagerInterventionRequest extends VersionActionRequest {
  @ApiProperty({ minLength: 1 })
  @RequiredText('reason', 10000)
  reason!: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @Optional()
  @IsInt({ message: 'progress phải là số nguyên.' })
  @Min(0, { message: 'progress phải từ 0 đến 100.' })
  @Max(100, { message: 'progress phải từ 0 đến 100.' })
  progress?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @Optional()
  @EffortHours('effortActualHours')
  effortActualHours?: number;
}

export class BlockerCreateRequest {
  @ApiProperty({ minLength: 1 })
  @RequiredText('cause', 10000)
  cause!: string;

  @ApiProperty({ minLength: 1 })
  @RequiredText('impact', 10000)
  impact!: string;
}

/** Tùy chọn với chủ R; bắt buộc với A khi resolve theo ngoại lệ PM-03 (service kiểm). */
export class ResolveBlockerRequest {
  @ApiPropertyOptional({ minLength: 1, maxLength: 1000 })
  @Optional()
  @RequiredText('resolutionNote', 1000)
  resolutionNote?: string;
}

export class CommentCreateRequest {
  @ApiProperty({ minLength: 1, maxLength: 5000 })
  @RequiredText('body', 5000)
  body!: string;
}

/** Work Update chỉ thêm mới nên không có expectedVersion. */
export class WorkUpdateCreateRequest {
  @ApiProperty({ minLength: 1, maxLength: 10000 })
  @RequiredText('content', 10000)
  content!: string;

  @ApiPropertyOptional({ format: 'uri' })
  @Optional()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'outputUrl phải là URL http/https hợp lệ.' },
  )
  @CharacterLength(1, 2048, { message: 'outputUrl quá dài.' })
  outputUrl?: string;
}

export class TaskBlockRequest extends VersionActionRequest {
  @ApiProperty({ minLength: 1 })
  @RequiredText('reason', 10000)
  reason!: string;
}

export class TaskUnblockRequest extends VersionActionRequest {
  @ApiPropertyOptional()
  @Optional()
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(0, 10000, { message: 'reason tối đa 10000 ký tự.' })
  reason?: string;
}

/** expectedVersion là version của assignment. */
export class EffortAllocationRequest extends VersionActionRequest {
  @ApiProperty({ minimum: 0, nullable: true, type: Number })
  @NotNull()
  @EffortHours('estimateHours')
  estimateHours!: number | null;
}

/** expectedVersion là version của assignment; reason bắt buộc khi Manager cập nhật thay R. */
export class RemainingEffortRequest extends VersionActionRequest {
  @ApiProperty({ minimum: 0, nullable: true, type: Number })
  @NotNull()
  @EffortHours('remainingEffortHours')
  remainingEffortHours!: number | null;

  @ApiPropertyOptional({ minLength: 1 })
  @Optional()
  @RequiredText('reason', 10000)
  reason?: string;
}

/** expectedVersion là version của task successor (task trên đường dẫn). */
export class DependencyCreateRequest extends VersionActionRequest {
  @ApiProperty({ format: 'uuid' })
  @Transform(lowerCase)
  @IsUUID('all', { message: 'predecessorTaskId phải là UUID hợp lệ.' })
  predecessorTaskId!: string;
}

export class ReasonRequest {
  @ApiProperty({ minLength: 1 })
  @RequiredText('reason', 10000)
  reason!: string;
}
