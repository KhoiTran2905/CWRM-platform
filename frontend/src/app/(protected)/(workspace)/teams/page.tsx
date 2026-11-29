"use client";

import { useState, type FormEvent } from "react";
import { Plus, UserPlus } from "lucide-react";
import { TeamPage, useTeamPage } from "@/components/team/team-page";
import { TeamMemberRow } from "@/components/team/team-member-row";
import { TeamClientError, addTeamMember, createRole, createTeam } from "@/lib/team/client";
import { parseTrimmedName } from "@/lib/team/validation";
import type { TeamView, WorkspaceMembership } from "@/lib/team/types";
import { RoleBadge, TeamEmpty, TeamInfoNote, TeamNotice, TeamPill, shortId } from "@/components/team/team-ui";

export default function TeamsPage() {
  return (
    <TeamPage
      eyebrow="Tổ chức / Team"
      title="Team, thành viên và Main Role"
      description="Manager quản lý Team, thành viên, Role chuyên môn và Main Role theo từng Team; Member xem Team mình tham gia. Manager/Member là quyền workspace, không phải nhãn kỹ năng."
    >
      <TeamsContent />
    </TeamPage>
  );
}

function AddTeamMemberForm({
  team,
  workspaceMembers,
  onNotice,
}: {
  team: TeamView;
  workspaceMembers: WorkspaceMembership[];
  onNotice: (kind: "success" | "warning" | "error", message: string) => void;
}) {
  const { refresh } = useTeamPage();
  const activeMemberIds = new Set(team.members.filter((m) => m.status === "ACTIVE").map((m) => m.userId));
  const candidates = workspaceMembers.filter((m) => m.status === "ACTIVE" && !activeMemberIds.has(m.userId));
  const [selectedUserId, setSelectedUserId] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selectedUserId) return;
    setAdding(true);
    setError(null);
    try {
      await addTeamMember(team.id, selectedUserId);
      setSelectedUserId("");
      try {
        await refresh();
        onNotice("success", `Đã thêm thành viên vào Team ${team.name}.`);
      } catch {
        onNotice("warning", `Đã thêm thành viên vào Team ${team.name}, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`);
      }
    } catch (cause) {
      const message = cause instanceof TeamClientError ? cause.message : "Không thêm được thành viên vào Team.";
      setError(message);
    } finally {
      setAdding(false);
    }
  }

  return (
    <div>
      <form className="team-inline-form" onSubmit={(event) => void submit(event)}>
        <label className="field">
          Thêm thành viên workspace vào Team
          <select
            value={selectedUserId}
            disabled={adding || candidates.length === 0}
            onChange={(event) => {
              setSelectedUserId(event.target.value);
              setError(null);
            }}
          >
            <option value="">
              {candidates.length === 0 ? "Không còn thành viên workspace khả dụng" : "Chọn thành viên…"}
            </option>
            {candidates.map((candidate) => (
              <option key={candidate.userId} value={candidate.userId}>
                {candidate.displayName || shortId(candidate.userId)} ({candidate.role})
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button button-secondary" disabled={adding || !selectedUserId}>
          <UserPlus size={14} />
          {adding ? "Đang thêm…" : "Thêm vào Team"}
        </button>
      </form>
      {error && <p className="team-inline-error">{error}</p>}
    </div>
  );
}

function TeamsContent() {
  const { data, refresh } = useTeamPage();
  const [notice, setNotice] = useState<{ kind: "success" | "warning" | "error"; message: string } | null>(null);
  const [teamName, setTeamName] = useState("");
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [roleName, setRoleName] = useState("");
  const [creatingRole, setCreatingRole] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  const memberCount = data.teams.reduce(
    (total, team) => total + team.members.filter((m) => m.status === "ACTIVE").length,
    0,
  );

  async function submitCreateTeam(event: FormEvent) {
    event.preventDefault();
    const trimmed = parseTrimmedName(teamName, 160);
    if (!trimmed) {
      setTeamError("Tên Team phải dài từ 1 đến 160 ký tự.");
      return;
    }
    setCreatingTeam(true);
    setTeamError(null);
    try {
      const created = await createTeam(trimmed);
      setTeamName("");
      try {
        await refresh();
        setNotice({ kind: "success", message: `Đã tạo Team "${created.name}".` });
      } catch {
        setNotice({ kind: "warning", message: `Đã tạo Team "${created.name}", nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.` });
      }
    } catch (cause) {
      setTeamError(cause instanceof TeamClientError ? cause.message : "Không tạo được Team.");
    } finally {
      setCreatingTeam(false);
    }
  }

  async function submitCreateRole(event: FormEvent) {
    event.preventDefault();
    const trimmed = parseTrimmedName(roleName, 100);
    if (!trimmed) {
      setRoleError("Tên Role phải dài từ 1 đến 100 ký tự.");
      return;
    }
    setCreatingRole(true);
    setRoleError(null);
    try {
      const created = await createRole({ name: trimmed });
      setRoleName("");
      try {
        await refresh();
        setNotice({ kind: "success", message: `Đã thêm Role chuyên môn "${created.name}".` });
      } catch {
        setNotice({ kind: "warning", message: `Đã thêm Role "${created.name}", nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.` });
      }
    } catch (cause) {
      setRoleError(cause instanceof TeamClientError ? cause.message : "Không tạo được Role.");
    } finally {
      setCreatingRole(false);
    }
  }

  return (
    <div className="team-page-stack">
      <div className="team-metric-grid">
        <div className="metric-card">
          <span>Vai trò workspace</span>
          <strong className="team-metric-role">
            <RoleBadge role={data.viewer.workspaceRole} />
          </strong>
          <small>{data.viewer.displayName}</small>
        </div>
        <div className="metric-card">
          <span>Team được truy cập</span>
          <strong>{data.teams.length}</strong>
          <small>Member chỉ thấy Team mình tham gia</small>
        </div>
        <div className="metric-card">
          <span>Thành viên đang hoạt động</span>
          <strong>{memberCount}</strong>
          <small>Tính trên các Team hiển thị</small>
        </div>
      </div>

      <TeamInfoNote>
        <strong>Main Role thuộc từng Team</strong> và tách biệt với vai trò workspace Manager/Member. Chỉ Manager được
        tạo Team, thêm/gỡ thành viên và đổi Main Role; Member chỉ đọc. Nhãn kỹ năng là năng lực, không cấp quyền hệ
        thống.
      </TeamInfoNote>

      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}

      {data.capabilities.canManageTeam && (
        <section className="panel" aria-labelledby="manager-team-tools-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">MANAGER / QUẢN TRỊ TEAM & ROLE</p>
              <h2 id="manager-team-tools-heading">Tạo Team và danh mục Main Role</h2>
            </div>
            <TeamPill tone="info">{data.roles.length} Role</TeamPill>
          </div>
          <div className="team-manager-forms">
            <div>
              <form className="team-inline-form" onSubmit={(event) => void submitCreateTeam(event)} noValidate>
                <label className="field">
                  Tên Team mới
                  <input
                    type="text"
                    value={teamName}
                    disabled={creatingTeam}
                    placeholder="Ví dụ: Engineering"
                    onChange={(event) => {
                      setTeamName(event.target.value);
                      setTeamError(null);
                    }}
                  />
                </label>
                <button type="submit" className="button button-primary" disabled={creatingTeam || !teamName.trim()}>
                  <Plus size={14} />
                  {creatingTeam ? "Đang tạo…" : "Tạo Team"}
                </button>
              </form>
              {teamError && <p className="team-inline-error">{teamError}</p>}
            </div>

            <div>
              <form className="team-inline-form" onSubmit={(event) => void submitCreateRole(event)} noValidate>
                <label className="field">
                  Thêm Role chuyên môn
                  <input
                    type="text"
                    value={roleName}
                    disabled={creatingRole}
                    placeholder="Ví dụ: Frontend Lead"
                    onChange={(event) => {
                      setRoleName(event.target.value);
                      setRoleError(null);
                    }}
                  />
                </label>
                <button type="submit" className="button button-secondary" disabled={creatingRole || !roleName.trim()}>
                  <Plus size={14} />
                  {creatingRole ? "Đang thêm…" : "Tạo Role"}
                </button>
              </form>
              {roleError && <p className="team-inline-error">{roleError}</p>}
            </div>
          </div>
        </section>
      )}

      {data.teams.length === 0 ? (
        <section className="panel">
          <TeamEmpty
            title="Chưa có Team nào"
            description="Bạn chưa thuộc Team nào trong workspace này, hoặc Manager chưa tạo Team."
            icon="users"
          />
        </section>
      ) : (
        <div className="team-team-list">
          {data.teams.map((team) => {
            const activeMembers = team.members.filter((member) => member.status === "ACTIVE");
            const inactiveMembers = team.members.filter((member) => member.status !== "ACTIVE");
            return (
            <section className="panel team-card" key={team.id} aria-labelledby={`team-${team.id}`}>
              <div className="section-header">
                <div>
                  <p className="eyebrow">TEAM</p>
                  <h2 id={`team-${team.id}`}>{team.name}</h2>
                </div>
                <div className="team-card-meta">
                  <TeamPill tone="info">
                    {team.members.filter((m) => m.status === "ACTIVE").length} thành viên
                  </TeamPill>
                  {data.capabilities.canManageTeam ? (
                    <TeamPill tone="violet">Manager có quyền quản lý Team</TeamPill>
                  ) : (
                    <TeamPill tone="neutral">Chỉ đọc</TeamPill>
                  )}
                </div>
              </div>

              {data.capabilities.canManageTeam && (
                <AddTeamMemberForm
                  team={team}
                  workspaceMembers={data.workspaceMembers ?? []}
                  onNotice={(kind, message) => setNotice({ kind, message })}
                />
              )}

              {activeMembers.length === 0 ? (
                <TeamEmpty
                  title="Team chưa có thành viên"
                  description="Thành viên đang hoạt động sẽ xuất hiện khi được thêm vào Team."
                  icon="users"
                />
              ) : (
                <div className="team-member-list">
                  {activeMembers.map((member) => (
                    <TeamMemberRow
                      key={`${team.id}:${member.userId}:${member.version}:${member.status}`}
                      teamId={team.id}
                      member={member}
                      roles={data.roles}
                      canManage={data.capabilities.canManageTeam}
                      onNotice={(kind, message) => setNotice({ kind, message })}
                    />
                  ))}
                </div>
              )}

              {data.capabilities.canManageTeam && inactiveMembers.length > 0 && (
                <details className="team-member-history">
                  <summary>Đã gỡ khỏi Team ({inactiveMembers.length})</summary>
                  <div className="team-member-list">
                    {inactiveMembers.map((member) => (
                      <TeamMemberRow
                        key={`${team.id}:${member.userId}:${member.version}:${member.status}`}
                        teamId={team.id}
                        member={member}
                        roles={data.roles}
                        canManage={false}
                        onNotice={(kind, message) => setNotice({ kind, message })}
                      />
                    ))}
                  </div>
                </details>
              )}
            </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
