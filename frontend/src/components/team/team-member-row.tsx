"use client";

import { useState } from "react";
import Link from "next/link";
import { membershipFailure } from "@/lib/team/membership-errors";
import { Save, UserMinus } from "lucide-react";
import type { Label, TeamMembership } from "@/lib/team/types";
import { TeamClientError, removeTeamMember, updateMainRole } from "@/lib/team/client";
import { useTeamPage } from "./team-page";
import { MembershipStatusBadge, RoleBadge, TeamPill } from "./team-ui";

export function TeamMemberRow({
  teamId,
  member,
  roles,
  canManage,
  onNotice,
}: {
  teamId: string;
  member: TeamMembership;
  roles: Label[];
  canManage: boolean;
  onNotice: (kind: "success" | "warning" | "error", message: string) => void;
}) {
  const { refresh } = useTeamPage();
  const initial = member.mainRoleId ?? "";
  const [selected, setSelected] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relatedTaskIds, setRelatedTaskIds] = useState<string[]>([]);
  const dirty = selected !== initial;
  const active = member.status === "ACTIVE";
  const busy = saving || removing;
  const displayName = member.displayName || "Thành viên";

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await updateMainRole(teamId, member.userId, {
        mainRoleId: selected === "" ? null : selected,
        expectedVersion: member.version,
      });
      try {
        await refresh();
        onNotice("success", `Đã lưu Main Role cho ${displayName}.`);
      } catch {
        onNotice(
          "warning",
          `Đã lưu Main Role cho ${displayName}, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`,
        );
      }
    } catch (cause) {
      const message =
        cause instanceof TeamClientError ? cause.message : "Không lưu được Main Role. Vui lòng thử lại.";
      setError(message);
      if (cause instanceof TeamClientError && cause.status === 409) {
        try {
          await refresh();
          onNotice("warning", "Main Role đã thay đổi ở phiên khác. Trang đã tải lại dữ liệu mới nhất; bạn có thể thử lại sau.");
        } catch {
          onNotice("error", "Main Role đã thay đổi ở phiên khác, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.");
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setRemoving(true);
    setError(null);
    setRelatedTaskIds([]);
    try {
      await removeTeamMember(teamId, member.userId);
      try {
        await refresh();
        onNotice("success", `Đã gỡ ${displayName} khỏi Team.`);
      } catch {
        onNotice(
          "warning",
          `Đã gỡ ${displayName} khỏi Team, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`,
        );
      }
    } catch (cause) {
      const failure = membershipFailure(cause instanceof TeamClientError ? cause : {});
      setError(failure.message);
      setRelatedTaskIds(failure.taskIds);
      onNotice("error", failure.message);
      if (cause instanceof TeamClientError && [401, 403, 404].includes(cause.status)) await refresh().catch(() => undefined);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="team-member-row">
      <div className="team-member-avatar" aria-hidden="true">
        {displayName.trim().charAt(0).toUpperCase()}
      </div>
      <div className="team-member-main">
        <div className="team-member-title-row">
          <strong>{displayName}</strong>
          <RoleBadge role={member.workspaceRole} />
          <MembershipStatusBadge status={member.status} />
        </div>
        {canManage && active ? (
          <div className="team-member-editor">
            <label className="field team-member-role-field">
              Main Role trong Team
              <select value={selected} onChange={(event) => setSelected(event.target.value)} disabled={busy}>
                <option value="">Không đặt Main Role</option>
                {roles.map((role) => (
                  <option value={role.id} key={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button button-primary"
              disabled={!dirty || busy}
              onClick={() => void save()}
            >
              <Save size={14} />
              {saving ? "Đang lưu…" : "Lưu Main Role"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => void remove()}
            >
              <UserMinus size={14} />
              {removing ? "Đang gỡ…" : "Gỡ khỏi Team"}
            </button>
            {!dirty && !busy && <TeamPill tone="neutral">Chưa thay đổi</TeamPill>}
          </div>
        ) : (
          <p className="team-member-meta">
            Main Role: <strong>{member.mainRoleName ?? "Chưa đặt"}</strong>
          </p>
        )}
        {error && <div role="alert"><p className="team-inline-error">{error}</p>
          {relatedTaskIds.length > 0 && <ul aria-label="Công việc đang chặn thay đổi thành viên">{relatedTaskIds.map((id, index) => <li key={id}><Link href={`/tasks/${id}`}>Xem công việc liên quan {index + 1}</Link></li>)}</ul>}
        </div>}
      </div>
    </div>
  );
}
