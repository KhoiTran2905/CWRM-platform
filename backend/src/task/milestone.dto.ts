import { Transform } from 'class-transformer';
import { IsInt, IsString, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CharacterLength } from '../auth/auth.dto.js';
import { DateTimeField, Optional, trim } from './task.dto.js';

/** M-02: name 1–160 ký tự sau trim (cột VARCHAR(160)); description tối đa 10000 như Task, chuỗi rỗng là không có mô tả. */
class MilestoneFields {
  @ApiProperty({ minLength: 1, maxLength: 160 })
  @Transform(trim)
  @IsString({ message: 'name phải là chuỗi.' })
  @CharacterLength(1, 160, {
    message: 'name sau khi bỏ khoảng trắng phải dài từ 1 đến 160 ký tự.',
  })
  name!: string;

  @ApiPropertyOptional({ maxLength: 10000 })
  @Optional()
  @IsString({ message: 'description phải là chuỗi.' })
  @CharacterLength(0, 10000, {
    message: 'description không được vượt quá 10000 ký tự.',
  })
  description?: string;

  @ApiProperty({ format: 'date-time' })
  @DateTimeField('deadlineAt')
  deadlineAt!: string;
}

export class MilestoneCreateRequest extends MilestoneFields {}

/** PATCH thay name và deadlineAt; thiếu description thì giữ nguyên, chuỗi rỗng thì xóa (M-02). */
export class MilestonePatchRequest extends MilestoneFields {
  @ApiProperty({ minimum: 1 })
  @IsInt({ message: 'expectedVersion phải là số nguyên.' })
  @Min(1, { message: 'expectedVersion phải từ 1 trở lên.' })
  expectedVersion!: number;
}

export class MilestoneConfirmRequest {
  @ApiProperty({ minimum: 1 })
  @IsInt({ message: 'expectedVersion phải là số nguyên.' })
  @Min(1, { message: 'expectedVersion phải từ 1 trở lên.' })
  expectedVersion!: number;
}
