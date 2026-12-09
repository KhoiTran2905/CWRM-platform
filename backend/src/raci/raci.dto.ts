import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CharacterLength } from '../auth/auth.dto.js';
import { VersionActionRequest } from '../assignment/open-work.dto.js';
import { lowerCase, Optional, trim } from '../task/task.dto.js';

export const MAX_POSITION = 2147483647;

const lowerCaseIds = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((id) => (typeof id === 'string' ? id.toLowerCase() : id))
    : value;

/** RaciContactsRequest: thay toàn bộ tập C và I; expectedVersion là version của task. */
export class RaciContactsRequest extends VersionActionRequest {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray({ message: 'consultantUserIds phải là mảng.' })
  @Transform(lowerCaseIds)
  @IsUUID('all', {
    each: true,
    message: 'consultantUserIds chỉ gồm UUID hợp lệ.',
  })
  @ArrayUnique({ message: 'consultantUserIds không được trùng.' })
  consultantUserIds!: string[];

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray({ message: 'informedUserIds phải là mảng.' })
  @Transform(lowerCaseIds)
  @IsUUID('all', {
    each: true,
    message: 'informedUserIds chỉ gồm UUID hợp lệ.',
  })
  @ArrayUnique({ message: 'informedUserIds không được trùng.' })
  informedUserIds!: string[];
}

export class TransferAccountabilityRequest extends VersionActionRequest {
  @ApiProperty({ format: 'uuid' })
  @Transform(lowerCase)
  @IsUUID('all', { message: 'newAccountableUserId phải là UUID hợp lệ.' })
  newAccountableUserId!: string;

  @ApiProperty({ minLength: 1 })
  @Transform(trim)
  @IsString({ message: 'reason phải là chuỗi.' })
  @CharacterLength(1, 10000, { message: 'reason không được để trống.' })
  reason!: string;
}

export class ChecklistItemCreateRequest {
  @ApiProperty({ minLength: 1, maxLength: 240 })
  @Transform(trim)
  @IsString({ message: 'title phải là chuỗi.' })
  @CharacterLength(1, 240, { message: 'title dài từ 1 đến 240 ký tự.' })
  title!: string;

  @ApiPropertyOptional({ minimum: 0 })
  @Optional()
  @IsInt({ message: 'position phải là số nguyên.' })
  @Min(0, { message: 'position phải từ 0 trở lên.' })
  @Max(MAX_POSITION, { message: 'position quá lớn.' })
  position?: number;
}

export class ChecklistItemPatchRequest extends VersionActionRequest {
  @ApiPropertyOptional({ minLength: 1, maxLength: 240 })
  @Optional()
  @Transform(trim)
  @IsString({ message: 'title phải là chuỗi.' })
  @CharacterLength(1, 240, { message: 'title dài từ 1 đến 240 ký tự.' })
  title?: string;

  @ApiPropertyOptional()
  @Optional()
  @IsBoolean({ message: 'isDone phải là true hoặc false.' })
  isDone?: boolean;

  @ApiPropertyOptional({ minimum: 0 })
  @Optional()
  @IsInt({ message: 'position phải là số nguyên.' })
  @Min(0, { message: 'position phải từ 0 trở lên.' })
  @Max(MAX_POSITION, { message: 'position quá lớn.' })
  position?: number;
}
