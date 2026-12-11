/**
 * Kiểu dữ liệu Milestone theo OpenAPI 0.3.6-draft (CWRM-43, Milestone API).
 * Giữ đúng phong bì, giới hạn trường và trạng thái mà backend đã triển khai.
 */

export const MILESTONE_STATUSES = ["OPEN", "READY", "COMPLETED"] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MILESTONE_NAME_MIN = 1;
export const MILESTONE_NAME_MAX = 160;
export const MILESTONE_DESCRIPTION_MAX = 10000;

export interface Milestone {
  id: string;
  teamId: string;
  name: string;
  description: string | null;
  deadlineAt: string;
  status: MilestoneStatus;
  doneTaskCount: number;
  totalTaskCount: number;
  confirmedAt: string | null;
  confirmedByUserId: string | null;
  version: number;
}

export interface MilestonePage {
  page: number;
  pageSize: number;
  total: number;
  items: Milestone[];
}

export interface MilestoneCreateInput {
  name: string;
  description?: string;
  deadlineAt: string;
}

export interface MilestonePatchInput {
  name: string;
  description?: string;
  deadlineAt: string;
  expectedVersion: number;
}

export interface MilestoneConfirmInput {
  expectedVersion: number;
}

export interface MilestoneListQuery {
  page?: number;
  pageSize?: number;
}
