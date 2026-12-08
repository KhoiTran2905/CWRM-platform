export interface RaciView { accountableUserId: string; responsibleUserIds: string[]; consultantUserIds: string[]; informedUserIds: string[] }
export interface ChecklistItem { id: string; assignmentId: string; title: string; isDone: boolean; position: number; version: number }
export interface ChecklistGroup { assignmentId: string; userId: string; displayName: string; taskRoleName: string | null; confirmedAt: string | null; items: ChecklistItem[] }
export type RaciAction = "start" | "submit-review" | "approve" | "return" | "contacts" | "accountable" | "checklist-create" | "checklist-update" | "checklist-delete" | "confirm" | "unconfirm";
