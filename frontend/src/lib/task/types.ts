import type { AssignmentMode, DeadlineType, Priority } from "./contract";

export * from "./contract";

export type TaskPriority = Priority;
export type TaskAssignmentMode = AssignmentMode;
export type TaskDeadlineType = DeadlineType;

export interface MilestoneOption {
  id: string;
  teamId: string;
  name: string;
  status: "OPEN" | "READY" | "COMPLETED";
  deadlineAt: string;
}

export interface TaskFormOptions {
  teams: Array<{ id: string; name: string }>;
  accountableUsers: Array<{
    teamId: string;
    userId: string;
    displayName: string;
  }>;
  failedTeamIds?: string[];
  teamsFailed?: boolean;
  teamsTruncated?: boolean;
  rolesFailed?: boolean;
  skillsFailed?: boolean;
  rolesTruncated?: boolean;
  skillsTruncated?: boolean;
  roles: Array<{ id: string; name: string }>;
  skills: Array<{ id: string; name: string }>;
  milestones?: MilestoneOption[];
  milestoneFailedTeamIds?: string[];
  milestoneTruncatedTeamIds?: string[];
}
