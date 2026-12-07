import { Transform } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateIf,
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

export const ASSIGNMENT_STATUSES = [
  'PENDING_ACCEPTANCE',
  'ACCEPTED',
  'DECLINED',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/** Query boolean dạng chuỗi: chỉ nhận 'true'/'false', giá trị khác để IsBoolean báo lỗi. */
const booleanQuery = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

class ExpectedVersion {
  @ApiProperty({ minimum: 1 })
  @IsInt({ message: 'expectedVersion phải là số nguyên.' })
  @Min(1, { message: 'expectedVersion phải từ 1 trở lên.' })
  expectedVersion!: number;
}

export class AssignmentListQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ASSIGNMENT_STATUSES })
  @IsOptional()
  @IsIn(ASSIGNMENT_STATUSES, {
    message: 'status không thuộc danh sách cho phép.',
  })
  status?: AssignmentStatus;

  @ApiPropertyOptional({
    description: 'true thì chỉ trả assignment chưa kết thúc',
  })
  @IsOptional()
  @Transform(booleanQuery)
  @IsBoolean({ message: 'active phải là true hoặc false.' })
  active?: boolean;
}

export class MyAssignmentListQuery extends AssignmentListQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'workspaceId phải có định dạng UUID hợp lệ.' })
  workspaceId?: string;
}

/** Contract: userIds tối thiểu 1, không trùng; taskRoleId tùy chọn, áp cho mọi assignment trong request. */
export class DirectAssignmentCreateRequest extends ExpectedVersion {
  @ApiProperty({ type: [String], format: 'uuid', minItems: 1 })
  @IsArray({ message: 'userIds phải là mảng.' })
  @ArrayMinSize(1, { message: 'userIds cần ít nhất một người.' })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((id) => (typeof id === 'string' ? id.toLowerCase() : id))
      : value,
  )
  @IsUUID('all', {
    each: true,
    message: 'Mỗi phần tử userIds phải là UUID hợp lệ.',
  })
  @ArrayUnique({ message: 'userIds không được trùng.' })
  userIds!: string[];

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @NullableOptional()
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskRoleId phải là UUID hợp lệ hoặc null.' })
  taskRoleId?: string | null;
}

/** oneOf của contract: ACCEPTED không có reason; DECLINED có reason tùy chọn nhưng nếu gửi thì không rỗng. */
export class AssignmentResponseRequest extends ExpectedVersion {
  @ApiProperty({ enum: ['ACCEPTED', 'DECLINED'] })
  @IsIn(['ACCEPTED', 'DECLINED'], {
    message: 'response phải là ACCEPTED hoặc DECLINED.',
  })
  response!: 'ACCEPTED' | 'DECLINED';

  /** Gửi kèm ACCEPTED thì service trả 400 (oneOf của contract không có reason cho ACCEPTED). */
  @ApiPropertyOptional({ minLength: 1, maxLength: 1000 })
  @Optional()
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(1, 1000, {
    message: 'reason nếu gửi phải dài từ 1 đến 1000 ký tự.',
  })
  reason?: string;
}

export class ReasonVersionRequest extends ExpectedVersion {
  @ApiProperty({ minLength: 1 })
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(1, 10000, { message: 'reason không được để trống.' })
  reason!: string;
}

export class TaskRolePatchRequest extends ReasonVersionRequest {
  @ApiProperty({ format: 'uuid', nullable: true })
  @ValidateIf((_object, value) => value !== null)
  @Transform(lowerCase)
  @IsUUID('all', { message: 'taskRoleId phải là UUID hợp lệ hoặc null.' })
  taskRoleId!: string | null;
}
