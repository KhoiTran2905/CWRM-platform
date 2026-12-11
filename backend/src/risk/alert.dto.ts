import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PageQuery } from '../common/pagination.dto.js';

const ALERT_TYPES = ['RISK', 'EARLY_DEPENDENCY', 'MILESTONE_CONFIRMATION'];
const ALERT_STATUSES = ['OPEN', 'RESOLVED'];

/** Query boolean dạng chuỗi: chỉ nhận 'true'/'false', giá trị khác để IsBoolean báo lỗi. */
const booleanQuery = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export class AlertListQuery extends PageQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', { message: 'workspaceId phải có định dạng UUID hợp lệ.' })
  workspaceId?: string;

  @ApiPropertyOptional({ enum: ALERT_STATUSES })
  @IsOptional()
  @IsIn(ALERT_STATUSES, { message: 'status không thuộc danh sách cho phép.' })
  status?: 'OPEN' | 'RESOLVED';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(booleanQuery)
  @IsBoolean({ message: 'unread phải là true hoặc false.' })
  unread?: boolean;

  @ApiPropertyOptional({ enum: ALERT_TYPES })
  @IsOptional()
  @IsIn(ALERT_TYPES, { message: 'type không thuộc danh sách cho phép.' })
  type?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: 'groupKey phải là chuỗi.' })
  @MaxLength(240, { message: 'groupKey tối đa 240 ký tự.' })
  groupKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(booleanQuery)
  @IsBoolean({ message: 'resolved phải là true hoặc false.' })
  resolved?: boolean;
}
