import { Transform, Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { lowerCase } from '../task/task.dto.js';

function PageParam(): PropertyDecorator {
  return (target, key) => {
    ApiPropertyOptional({ minimum: 1, default: 1 })(target, key);
    Type(() => Number)(target, key);
    IsInt({ message: `${String(key)} phải là số nguyên.` })(target, key);
    Min(1, { message: `${String(key)} phải từ 1 trở lên.` })(target, key);
  };
}

function PageSizeParam(): PropertyDecorator {
  return (target, key) => {
    ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })(target, key);
    Type(() => Number)(target, key);
    IsInt({ message: `${String(key)} phải là số nguyên.` })(target, key);
    Min(1, { message: `${String(key)} phải từ 1 trở lên.` })(target, key);
    Max(100, { message: `${String(key)} không được vượt quá 100.` })(
      target,
      key,
    );
  };
}

/** GET /dashboard/my-work: ba section phân trang độc lập. */
export class MyWorkQuery {
  @ApiProperty({ format: 'uuid' })
  @Transform(lowerCase)
  @IsUUID('all', { message: 'workspaceId phải có định dạng UUID hợp lệ.' })
  workspaceId!: string;

  @PageParam() myTasksPage = 1;
  @PageSizeParam() myTasksPageSize = 20;
  @PageParam() pendingDirectAssignmentsPage = 1;
  @PageSizeParam() pendingDirectAssignmentsPageSize = 20;
  @PageParam() myOpenWorkRequestsPage = 1;
  @PageSizeParam() myOpenWorkRequestsPageSize = 20;
}
