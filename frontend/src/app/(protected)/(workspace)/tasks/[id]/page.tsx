import { collectComplete, type CollectedItems } from "@/lib/assignment/pagination";
import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import {
  accessToken,
  backendRequest,
  isWorkspaceManager,
  requireWorkspace,
  requireAccount,
} from "@/lib/auth/server";
import { getTaskServer as getTask } from "@/lib/task/server";
import {
  checkOpenWorkEligibilityServer,
  listTaskAssignmentsServer,
  listTaskOpenWorkRequestsServer,
} from "@/lib/assignment/server";
import {
  toAssignmentErrorInfo,
  type AssignmentErrorInfo,
  type Assignment,
  type OpenWorkEligibility,
  type OpenWorkRequest,
} from "@/lib/assignment";
import { DirectAssignmentPanel } from "@/components/assignment/direct-assignment-panel";
import { ExecutionPanel } from "@/components/execution/execution-panel";
import { RaciPanel } from "@/components/raci/raci-panel";
import { RiskTaskPanel } from "@/components/risk/risk-task-panel";
import { WithdrawalPanel } from "@/components/assignment/withdrawal-panel";
import type { Task as AssignmentTask } from "@/components/task/types";
import { TaskOpenWorkPanel } from "@/components/open-work/task-open-work-panel";
import type { Task as ContractTask } from "@/lib/task/contract";
import { canEditTask, canUpdateRequiredPeople } from "@/lib/task/permissions";
import { toTaskErrorInfo } from "@/components/task/errors";
import { TaskErrorPanel } from "@/components/task/task-error-panel";
import { RequiredPeopleEditor } from "@/components/task/required-people-editor";
import { getWorkspaceFormOptions } from "@/components/task/workspace-options";
import {
  assignmentModeLabel,
  deadlineTypeLabel,
  formatDateTimeVn,
  formatHours,
  priorityLabel,
  resolveCatalogLabels,
} from "@/components/task/task-format";
import type { Task, TaskStatus } from "@/components/task/types";
import { ArrowLeft, Pencil } from "lucide-react";
import "@/components/risk/risk.css";
import "@/components/task-crud.css";

function statusBadgeClass(status: TaskStatus): string {
  switch (status) {
    case "TO_DO":
      return "task-badge task-badge-todo";
    case "IN_PROGRESS":
      return "task-badge task-badge-inprogress";
    case "BLOCKED":
      return "task-badge task-badge-blocked";
    case "REVIEW":
      return "task-badge task-badge-review";
    case "DONE":
      return "task-badge task-badge-done";
    default:
      return "task-badge";
  }
}

function statusBadgeLabel(status: TaskStatus): string {
  switch (status) {
    case "TO_DO":
      return "Chờ thực hiện";
    case "IN_PROGRESS":
      return "Đang thực hiện";
    case "BLOCKED":
      return "Đang gặp trở ngại";
    case "REVIEW":
      return "Chờ nghiệm thu";
    case "DONE":
      return "Hoàn thành";
    default:
      return status;
  }
}

interface TeamMemberApiItem {
  userId?: unknown;
  displayName?: unknown;
  status?: unknown;
}

async function loadTeamMembers(
  teamId: string,
): Promise<Array<{ userId: string; displayName: string }>> {
  const token = await accessToken();
  if (!token) throw new Error("Phiên đăng nhập không còn hiệu lực.");
  const result = await collectComplete<TeamMemberApiItem>((page, pageSize) =>
    backendRequest(`/teams/${encodeURIComponent(teamId)}/members?page=${page}&pageSize=${pageSize}`, { token }),
  );
  return result.items
    .filter((member): member is TeamMemberApiItem & { userId: string } =>
      typeof member.userId === "string" && member.status === "ACTIVE")
    .map((member) => ({ userId: member.userId, displayName:
      typeof member.displayName === "string" && member.displayName.trim()
        ? member.displayName : "Thành viên trong nhóm" }));
}

// This authenticated page waits for fresh API data before navigation completes.
export const instant = false;

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const workspace = await requireWorkspace();
  const account = await requireAccount();
  const { id } = await params;

  let task: Task | null = null;
  let errorInfo = null;

  try {
    task = await getTask(id);
  } catch (error) {
    errorInfo = toTaskErrorInfo(error);
  }

  if (errorInfo || !task) {
    return (
      <AppShell>
        <PageHeading
          eyebrow="CHI TIẾT CÔNG VIỆC"
          title="Không thể hiển thị công việc"
          description="Công việc được yêu cầu không tìm thấy hoặc bạn không có quyền truy cập."
          action={
            <Link className="button button-secondary" href="/tasks">
              ← Danh sách công việc
            </Link>
          }
        />
        <TaskErrorPanel
          error={
            errorInfo ?? {
              status: 404,
              code: "NOT_FOUND",
              message: `Không tìm thấy công việc với mã ${id}.`,
              fields: {},
            }
          }
          backHref="/tasks"
          backLabel="← Danh sách công việc"
          retryHref={`/tasks/${id}`}
        />
      </AppShell>
    );
  }

  const options = await getWorkspaceFormOptions(workspace.id);
  const canManageAssignments = await isWorkspaceManager(workspace.id);

  let assignments: CollectedItems<Assignment> | null = null;
  let assignmentsError: AssignmentErrorInfo | null = null;
  try {
    assignments = await collectComplete<Assignment>((page, pageSize) => listTaskAssignmentsServer(task.id, { page, pageSize }));
  } catch (error) {
    assignmentsError = toAssignmentErrorInfo(error);
  }

  let eligibility: OpenWorkEligibility | null = null;
  let eligibilityError: AssignmentErrorInfo | null = null;
  let openWorkRequests: OpenWorkRequest[] = [];
  let openWorkRequestsError: AssignmentErrorInfo | null = null;

  if (task.assignmentMode === "OPEN_WORK") {
    try {
      eligibility = await checkOpenWorkEligibilityServer(task.id);
    } catch (error) {
      eligibilityError = toAssignmentErrorInfo(error);
    }
    try {
      const page = await collectComplete<OpenWorkRequest>((page, pageSize) => listTaskOpenWorkRequestsServer(task.id, { page, pageSize }));
      openWorkRequests = page.items;
    } catch (error) {
      openWorkRequestsError = toAssignmentErrorInfo(error);
    }
  }

  let teamMembers: Array<{ userId: string; displayName: string }> = [];
  let teamMembersError: AssignmentErrorInfo | null = null;
  if (canManageAssignments) {
    try { teamMembers = await loadTeamMembers(task.teamId); }
    catch (error) { teamMembersError = toAssignmentErrorInfo(error); }
  }

  const canEdit = canEditTask(task);
  const canUpdatePeople = canUpdateRequiredPeople(task);

  const responsibleList =
    task.responsibleUsers && task.responsibleUsers.length > 0
      ? task.responsibleUsers
      : [];

  return (
    <AppShell>
      <div className="task-detail-container">
        <PageHeading
          eyebrow={task.teamName}
          title={task.title}
          action={
            <div className="button-row">
              <Link className="button button-secondary" href="/tasks">
                <ArrowLeft size={14} />
                <span>Danh sách công việc</span>
              </Link>
              {canEdit ? (
                <Link className="button button-primary" href={`/tasks/${task.id}/edit`}>
                  <Pencil size={14} />
                  <span>Chỉnh sửa công việc</span>
                </Link>
              ) : null}
            </div>
          }
        />

        {/* Status bar */}
        <div
          className="panel"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 16,
            marginBottom: 20,
            padding: "16px 20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span className={statusBadgeClass(task.status)} style={{ fontSize: 13, padding: "4px 10px" }}>
              {statusBadgeLabel(task.status)}
            </span>
            <span className="task-pill" style={{ fontWeight: 600 }}>
              Độ ưu tiên: {priorityLabel(task.priority)}
            </span>
            <span className="task-pill">
              {assignmentModeLabel(task.assignmentMode)}
            </span>
            <span className="task-pill">
              {!task.risk
                ? task.status === "DONE"
                  ? "Rủi ro: Không áp dụng (Đã xong)"
                  : "Rủi ro: Chưa đánh giá"
                : !task.risk.isCurrent
                  ? "Rủi ro: Đánh giá đã cũ"
                  : `Rủi ro: ${
                      task.risk.riskLevel === "HIGH"
                        ? "Cao"
                        : task.risk.riskLevel === "MEDIUM"
                          ? "Trung bình"
                          : "Thấp"
                    }`}
            </span>
            <Link className="button button-secondary" href={`/risk?taskId=${task.id}`}>
              Mở bảng rủi ro
            </Link>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 600 }}>
              Tiến độ thực tế:
            </span>
            <strong style={{ fontSize: 14 }}>{task.progress}%</strong>
            <div
              style={{
                width: 100,
                height: 8,
                borderRadius: 4,
                background: "var(--border)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${task.progress}%`,
                  height: "100%",
                  background: "var(--primary)",
                  borderRadius: 4,
                }}
              />
            </div>
          </div>
        </div>

        <div className="task-assignment-layout">
          <DirectAssignmentPanel
            task={task as AssignmentTask}
            initialAssignments={assignments}
            initialError={assignmentsError ?? teamMembersError}
            teamMembers={teamMembers}
            roles={options.roles}
            canManage={canManageAssignments}
          />

          {task.assignmentMode === "OPEN_WORK" ? (
            <TaskOpenWorkPanel
              task={task as unknown as ContractTask}
              eligibility={eligibility}
              requests={openWorkRequests}
              teamMembers={teamMembers}
              roles={options.roles}
              showSlotSummary={false}
              dataReady={!eligibilityError && !openWorkRequestsError}
              isManager={canManageAssignments}
            />
          ) : null}
        </div>


        <WithdrawalPanel key={task.id} task={task} workspaceId={workspace.id} currentUserId={account.id}
          isManager={canManageAssignments} members={teamMembers} roles={options.roles}
          dataReady={!assignmentsError && !teamMembersError && !options.rolesFailed && !options.rolesTruncated} />

        <RaciPanel key={task.id} taskId={task.id} currentUserId={account.id} members={teamMembers}
          managers={options.accountableUsers.filter(m => m.teamId === task.teamId)}
          catalogReady={!teamMembersError && !(options.failedTeamIds ?? []).includes(task.teamId)} />
        <ExecutionPanel key={`exec-${task.id}`} task={task as unknown as ContractTask} currentUserId={account.id}
          isManager={canManageAssignments} members={teamMembers}
          managers={options.accountableUsers.filter(m => m.teamId === task.teamId)}
          initialAssignments={assignments} />
        <RiskTaskPanel key={`risk-${task.id}`} taskId={task.id} title={task.title} isManager={canManageAssignments} />
        {/* Two-column layout */}
        <div className="two-column-layout">
          {/* Left Column: Core info & Dependencies */}
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <section className="panel" aria-labelledby="core-heading">
              <div className="section-header">
                <div>
                  <p className="eyebrow">CỐT LÕI</p>
                  <h2 id="core-heading">Thông tin công việc</h2>
                </div>
              </div>

              <div className="detail-grid">
                <div>
                  <span>Nhóm phụ trách</span>
                  <strong>{task.teamName}</strong>
                </div>
                <div>
                  <span>Milestone</span>
                  <strong>{task.milestoneName ?? "Chưa gắn milestone"}</strong>
                </div>
                <div>
                  <span>Hạn hoàn thành (GMT+7)</span>
                  <strong>{formatDateTimeVn(task.deadlineAt)}</strong>
                </div>
                <div>
                  <span>Loại hạn chót</span>
                  <strong>
                    {deadlineTypeLabel(task.deadlineType)}
                    {task.deadlineType === "FIXED" ? " (yêu cầu lý do khi đổi)" : ""}
                  </strong>
                </div>
                <div>
                  <span>Ước lượng thời gian</span>
                  <strong>{formatHours(task.effortEstimateHours)}</strong>
                </div>
                <div>
                  <span>Trở ngại đang mở</span>
                  <strong style={{ color: task.openBlockerCount > 0 ? "#dc2626" : "inherit" }}>
                    {task.openBlockerCount} trở ngại
                  </strong>
                </div>
                <div>
                  <span>Thời điểm tạo</span>
                  <small>{formatDateTimeVn(task.createdAt)}</small>
                </div>
                <div>
                  <span>Cập nhật gần nhất</span>
                  <small>{formatDateTimeVn(task.updatedAt)}</small>
                </div>
              </div>

              {task.description ? (
                <>
                  <div className="divider" />
                  <div>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
                      Mô tả & Tiêu chí nghiệm thu
                    </span>
                    <p style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                      {task.description}
                    </p>
                  </div>
                </>
              ) : null}
            </section>

            {/* Dependencies */}
            <details className="panel task-secondary-details">
              <summary>Quan hệ công việc</summary>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--heading)" }}>
                    Cần hoàn thành trước
                  </span>
                  {task.predecessors && task.predecessors.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {task.predecessors.map((p) => (
                        <div
                          key={p.taskId}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "8px 12px",
                            borderRadius: 6,
                            background: "var(--card-soft)",
                            border: "1px solid var(--border)",
                            fontSize: 12,
                          }}
                        >
                          <div>
                            <Link href={`/tasks/${p.taskId}`} className="text-link" style={{ fontWeight: 600 }}>
                              {p.title}
                            </Link>
                            <span style={{ color: "var(--muted)", marginLeft: 6 }}>
                              ({p.teamName})
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span className={statusBadgeClass(p.status)}>
                              {statusBadgeLabel(p.status)}
                            </span>
                            {p.dependencyWarning ? (
                              <span style={{ color: "#d97706", fontSize: 11, fontWeight: 700 }}>
                                ⚠ {p.dependencyWarning}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="helper-note" style={{ margin: "4px 0 0" }}>
                      Không có công việc tiền nhiệm.
                    </p>
                  )}
                </div>

                <div className="divider" />

                <div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--heading)" }}>
                    Công việc tiếp theo
                  </span>
                  {task.successors && task.successors.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {task.successors.map((s) => (
                        <div
                          key={s.taskId}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "8px 12px",
                            borderRadius: 6,
                            background: "var(--card-soft)",
                            border: "1px solid var(--border)",
                            fontSize: 12,
                          }}
                        >
                          <div>
                            <Link href={`/tasks/${s.taskId}`} className="text-link" style={{ fontWeight: 600 }}>
                              {s.title}
                            </Link>
                            <span style={{ color: "var(--muted)", marginLeft: 6 }}>
                              ({s.teamName})
                            </span>
                          </div>
                          <span className={statusBadgeClass(s.status)}>
                            {statusBadgeLabel(s.status)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="helper-note" style={{ margin: "4px 0 0" }}>
                      Không có công việc kế nhiệm.
                    </p>
                  )}
                </div>
              </div>
            </details>
          </div>

          {/* Right Column: People & Skills */}
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {/* RACI Responsibilities & Required People */}
            <section className="panel" aria-labelledby="raci-heading">
              <div className="section-header">
                <div>
                  <p className="eyebrow">RACI / TRÁCH NHIỆM</p>
                  <h2 id="raci-heading">Phân định nhân sự</h2>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {/* Accountable (A) */}
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: 8,
                    background: "var(--card-soft)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span
                      style={{
                        background: "#1f3a5f",
                        color: "#fff",
                        width: 22,
                        height: 22,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      A
                    </span>
                    <strong style={{ fontSize: 13 }}>Người phê duyệt (A)</strong>
                  </div>
                  <p style={{ margin: "0 0 2px", fontSize: 13, fontWeight: 700, color: "var(--heading)" }}>
                    {task.accountableUser?.displayName ?? "Chưa chỉ định"}
                  </p>
                  <small style={{ color: "var(--muted)", fontSize: 11 }}>
                    Người duy nhất chịu trách nhiệm nghiệm thu và phê duyệt hoàn thành.
                  </small>
                </div>

                {/* Responsible (R) */}
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: 8,
                    background: "var(--card-soft)",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span
                      style={{
                        background: "#0f766e",
                        color: "#fff",
                        width: 22,
                        height: 22,
                        display: "grid",
                        placeItems: "center",
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      R
                    </span>
                    <strong style={{ fontSize: 13 }}>Người thực hiện (R)</strong>
                  </div>

                  {responsibleList.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {responsibleList.map((user) => (
                        <div
                          key={user.assignmentId || user.userId}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            fontSize: 12,
                            padding: "4px 0",
                            borderBottom: "1px solid var(--border)",
                          }}
                        >
                          <div>
                            <strong>{user.displayName}</strong>
                            {user.taskRoleName ? (
                              <span style={{ color: "var(--muted)", marginLeft: 6 }}>
                                · {user.taskRoleName}
                              </span>
                            ) : null}
                          </div>
                          {user.confirmedAt ? (
                            <span style={{ color: "#15803d", fontSize: 11, fontWeight: 600 }}>
                              ✓ Đã xác nhận
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted)", fontSize: 11 }}>
                              Chờ xác nhận
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : task.responsibleUserIds && task.responsibleUserIds.length > 0 ? (
                    <p style={{ margin: 0, fontSize: 12 }}>
                      Đã gán {task.responsibleUserIds.length} người thực hiện.
                    </p>
                  ) : (
                    <p className="helper-note" style={{ margin: 0 }}>
                      Chưa có người nhận việc (R). Trách nhiệm R được xác lập khi thành viên chấp nhận đề nghị hoặc được duyệt nhận việc.
                    </p>
                  )}
                </div>

                {/* Dedicated Required People Editor */}
                {canUpdatePeople ? (
                  <RequiredPeopleEditor
                    taskId={task.id}
                    initialPeople={task.requiredPeople}
                    version={task.version}
                    occupiedSlots={task.occupiedSlots}
                  />
                ) : (
                  <div className="task-required-people-box" id="required-people">
                    <h3>Số lượng nhân sự cần thực hiện</h3>
                    <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--text-2)" }}>
                      Hiện tại cần <strong>{task.requiredPeople}</strong> người
                      {typeof task.occupiedSlots === "number"
                        ? ` (${task.occupiedSlots} vị trí đã sử dụng hoặc đang giữ chỗ)`
                        : ""}
                      .
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Role & Skill requirements */}
            <details className="panel task-secondary-details">
              <summary>Vai trò và kỹ năng yêu cầu</summary>

              {(() => {
                const roleLabels = resolveCatalogLabels(task.requiredRoleIds, options.roles, {
                  failed: options.rolesFailed,
                  truncated: options.rolesTruncated,
                });
                const skillLabels = resolveCatalogLabels(task.requiredSkillIds, options.skills, {
                  failed: options.skillsFailed,
                  truncated: options.skillsTruncated,
                });

                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    <div>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--heading)", display: "block", marginBottom: 6 }}>
                        Vai trò chuyên môn
                      </span>
                      {!task.requiredRoleIds || task.requiredRoleIds.length === 0 ? (
                        <p className="helper-note" style={{ margin: 0 }}>
                          Không bắt buộc vai trò cụ thể.
                        </p>
                      ) : (
                        <>
                          {roleLabels.names.length > 0 && (
                            <div className="task-pill-list">
                              {roleLabels.names.map((name, idx) => (
                                <span className="task-pill" key={`${name}-${idx}`}>
                                  {name}
                                </span>
                              ))}
                            </div>
                          )}
                          {(options.rolesFailed || roleLabels.incomplete) && (
                            <div className="task-alert task-alert-warning" role="alert" style={{ marginTop: 8 }}>
                              <span>
                                {options.rolesFailed
                                  ? `Chưa tải được danh mục vai trò (${roleLabels.missingCount} vai trò chưa hiển thị được tên).`
                                  : `Còn ${roleLabels.missingCount} vai trò chưa có tên trong danh mục đã tải.`}
                              </span>
                              <Link className="button button-secondary" href={`/tasks/${task.id}`} style={{ marginLeft: 8 }}>
                                Thử lại
                              </Link>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="divider" />

                    <div>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--heading)", display: "block", marginBottom: 6 }}>
                        Kỹ năng yêu cầu
                      </span>
                      {!task.requiredSkillIds || task.requiredSkillIds.length === 0 ? (
                        <p className="helper-note" style={{ margin: 0 }}>
                          Không bắt buộc kỹ năng cụ thể.
                        </p>
                      ) : (
                        <>
                          {skillLabels.names.length > 0 && (
                            <div className="task-pill-list">
                              {skillLabels.names.map((name, idx) => (
                                <span className="task-pill" key={`${name}-${idx}`}>
                                  {name}
                                </span>
                              ))}
                            </div>
                          )}
                          {(options.skillsFailed || skillLabels.incomplete) && (
                            <div className="task-alert task-alert-warning" role="alert" style={{ marginTop: 8 }}>
                              <span>
                                {options.skillsFailed
                                  ? `Chưa tải được danh mục kỹ năng (${skillLabels.missingCount} kỹ năng chưa hiển thị được tên).`
                                  : `Còn ${skillLabels.missingCount} kỹ năng chưa có tên trong danh mục đã tải.`}
                              </span>
                              <Link className="button button-secondary" href={`/tasks/${task.id}`} style={{ marginLeft: 8 }}>
                                Thử lại
                              </Link>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </details>
          </div>
        </div>

        {(eligibilityError || openWorkRequestsError) && task.assignmentMode === "OPEN_WORK" ? (
          <div className="task-alert task-alert-warning" role="alert" style={{ marginTop: 16 }}>
            <span>
              Chưa tải đầy đủ thông tin nhận việc tự do
              {eligibilityError ? `: ${eligibilityError.message}` : ""}
              {openWorkRequestsError ? `: ${openWorkRequestsError.message}` : ""}
            </span>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
