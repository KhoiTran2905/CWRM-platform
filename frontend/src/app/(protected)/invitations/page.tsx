"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { AppShell, PageHeading } from "@/components/app-shell";
import { useAppContext } from "@/components/app-context";
import { TeamPage, useTeamPage } from "@/components/team/team-page";
import { InvitationCard } from "@/components/team/invitation-card";
import { TeamClientError, acceptInvitation, declineInvitation, fetchMyInvitations, inviteMember } from "@/lib/team/client";
import { isValidEmail } from "@/lib/team/validation";
import { TeamEmpty, TeamInfoNote, TeamNotice, TeamPill } from "@/components/team/team-ui";
import type { WorkspaceInvitation } from "@/lib/team/types";

export default function InvitationsPage() {
  const { workspace } = useAppContext();
  if (!workspace) return <IncomingInvitations />;
  return (
    <TeamPage
      eyebrow="Tổ chức / Lời mời"
      title="Lời mời vào Workspace"
      description="Chấp nhận hoặc từ chối lời mời vào workspace. Manager có thể gửi lời mời cho tài khoản đã đăng ký và theo dõi trạng thái."
    >
      <InvitationsContent />
    </TeamPage>
  );
}

function IncomingInvitations() {
  const [items, setItems] = useState<WorkspaceInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "warning"; message: string } | null>(null);
  const [busy, setBusy] = useState<{ id: string; action: "accept" | "decline" } | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    fetchMyInvitations()
      .then((next) => { if (active) { setItems(next); setError(null); } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Không tải được lời mời."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  async function respond(invitation: WorkspaceInvitation, action: "accept" | "decline") {
    setBusy({ id: invitation.id, action });
    setError(null);
    setNotice(null);
    try {
      if (action === "accept") await acceptInvitation(invitation.id);
      else await declineInvitation(invitation.id);
      setNotice({ kind: "success", message: action === "accept" ? `Đã chấp nhận lời mời vào ${invitation.workspaceName}. Chọn Workspace để bắt đầu.` : `Đã từ chối lời mời vào ${invitation.workspaceName}.` });
    } catch (cause) {
      if (
        cause instanceof TeamClientError &&
        (cause.status === 409 ||
          cause.status === 404 ||
          (cause.status === 422 && cause.code === "INVALID_STATE_TRANSITION"))
      ) {
        setNotice({
          kind: "warning",
          message: "Lời mời đã được xử lý hoặc thay đổi trạng thái trước đó. Hệ thống đang cập nhật lại danh sách.",
        });
      } else {
        setError(cause instanceof Error ? cause.message : "Không phản hồi được lời mời.");
      }
    } finally {
      setBusy(null);
      setReload((value) => value + 1);
    }
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="Tổ chức / Lời mời"
        title="Lời mời vào Workspace"
        description="Bạn có thể chấp nhận hoặc từ chối lời mời trước khi tham gia Workspace."
        action={<Link className="button button-secondary" href="/workspaces">Chọn Workspace</Link>}
      />
      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}
      {error && <TeamNotice kind="error">{error}</TeamNotice>}
      <section className="panel team-page-stack" aria-label="Lời mời của tôi">
        {loading ? (
          <p role="status">Đang tải lời mời…</p>
        ) : items.length === 0 ? (
          <TeamEmpty title="Chưa có lời mời" description="Lời mời gửi tới tài khoản của bạn sẽ xuất hiện tại đây." />
        ) : (
          <div className="team-invitation-list">
            {items.map((invitation) => (
              <InvitationCard
                key={invitation.id}
                invitation={invitation}
                mode="received"
                busy={busy?.id === invitation.id ? busy.action : null}
                onAccept={() => void respond(invitation, "accept")}
                onDecline={() => void respond(invitation, "decline")}
              />
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}

function InvitationsContent() {
  const { data, refresh } = useTeamPage();
  const [busy, setBusy] = useState<{ id: string; action: "accept" | "decline" } | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "warning" | "error"; message: string } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const pending = data.myInvitations.filter((invitation) => invitation.status === "PENDING");
  const processed = data.myInvitations.filter((invitation) => invitation.status !== "PENDING");
  const recipientNames = new Map(
    (data.workspaceMembers ?? [])
      .filter((member) => Boolean(member.displayName))
      .map((member) => [member.userId, member.displayName as string] as const),
  );

  async function respond(invitation: WorkspaceInvitation, action: "accept" | "decline") {
    setBusy({ id: invitation.id, action });
    setNotice(null);
    try {
      if (action === "accept") await acceptInvitation(invitation.id);
      else await declineInvitation(invitation.id);
      try {
        await refresh();
        setNotice({
          kind: "success",
          message:
            action === "accept"
              ? `Đã chấp nhận lời mời vào ${invitation.workspaceName}.`
              : `Đã từ chối lời mời vào ${invitation.workspaceName}.`,
        });
      } catch {
        setNotice({
          kind: "warning",
          message: `${
            action === "accept" ? "Đã chấp nhận" : "Đã từ chối"
          } lời mời, nhưng tải lại danh sách thất bại. Vui lòng tải lại trang.`,
        });
      }
    } catch (cause) {
      if (
        cause instanceof TeamClientError &&
        (cause.status === 409 ||
          cause.status === 404 ||
          (cause.status === 422 && cause.code === "INVALID_STATE_TRANSITION"))
      ) {
        try {
          await refresh();
          setNotice({
            kind: "warning",
            message: "Lời mời đã được xử lý hoặc thay đổi trạng thái trước đó. Trang đã tải lại dữ liệu mới nhất.",
          });
        } catch {
          setNotice({
            kind: "error",
            message: "Lời mời đã được xử lý hoặc thay đổi trạng thái trước đó, nhưng tải lại danh sách thất bại. Vui lòng tải lại trang.",
          });
        }
      } else {
        setNotice({
          kind: "error",
          message: cause instanceof TeamClientError ? cause.message : "Không phản hồi được lời mời. Vui lòng thử lại.",
        });
      }
    } finally {
      setBusy(null);
    }
  }

  async function submitInvite(event: FormEvent) {
    event.preventDefault();
    const normalized = inviteEmail.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      setInviteError("Nhập địa chỉ email hợp lệ của tài khoản đã đăng ký.");
      return;
    }
    setInviting(true);
    setInviteError(null);
    setNotice(null);
    try {
      await inviteMember(normalized);
      setInviteEmail("");
      try {
        await refresh();
        setNotice({ kind: "success", message: `Đã gửi lời mời tới ${normalized}.` });
      } catch {
        setNotice({
          kind: "warning",
          message: `Đã gửi lời mời tới ${normalized}, nhưng tải lại danh sách thất bại. Vui lòng tải lại trang.`,
        });
      }
    } catch (cause) {
      const message =
        cause instanceof TeamClientError ? cause.message : "Không gửi được lời mời. Vui lòng thử lại.";
      setInviteError(message);
    } finally {
      setInviting(false);
    }
  }

  return (
    <div className="team-page-stack">
      <div className="team-metric-scope">
        <p className="eyebrow">LỜI MỜI GỬI TỚI BẠN</p>
        <p className="helper-note">
          Ba bộ đếm dưới đây chỉ tính lời mời gửi tới tài khoản đang đăng nhập, không phải lời mời bạn đã gửi với tư cách Manager.
        </p>
      </div>
      <div className="team-metric-grid">
        <div className="metric-card">
          <span>Lời mời chờ bạn phản hồi</span>
          <strong>{pending.length}</strong>
          <small>Lời mời gửi tới bạn đang chờ xử lý</small>
        </div>
        <div className="metric-card">
          <span>Lời mời bạn đã chấp nhận</span>
          <strong>{data.myInvitations.filter((entry) => entry.status === "ACCEPTED").length}</strong>
          <small>Lời mời gửi tới bạn đã xử lý</small>
        </div>
        <div className="metric-card">
          <span>Lời mời bạn đã từ chối</span>
          <strong>{data.myInvitations.filter((entry) => entry.status === "DECLINED").length}</strong>
          <small>Lời mời gửi tới bạn đã xử lý</small>
        </div>
      </div>

      <TeamInfoNote>
        Chấp nhận lời mời chỉ phản hồi lời mời vào workspace (tài khoản phải đã đăng ký trước). Vai trò Manager/Member và
        Main Role trong Team được quản lý ở màn hình Team; nhãn kỹ năng không phải quyền hệ thống.
      </TeamInfoNote>

      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}

      <section className="panel" aria-labelledby="pending-invitations-heading">
        <div className="section-header">
          <div>
            <p className="eyebrow">CẦN PHẢN HỒI</p>
            <h2 id="pending-invitations-heading">Lời mời đang chờ bạn phản hồi ({pending.length})</h2>
          </div>
          <TeamPill tone={pending.length > 0 ? "warning" : "neutral"}>
            {pending.length > 0 ? "Có lời mời cần xử lý" : "Không có lời mời"}
          </TeamPill>
        </div>
        {pending.length === 0 ? (
          <TeamEmpty
            title="Không có lời mời đang chờ"
            description="Khi có lời mời mới vào workspace, lời mời sẽ xuất hiện tại đây để bạn chấp nhận hoặc từ chối."
          />
        ) : (
          <div className="team-invitation-list">
            {pending.map((invitation) => (
              <InvitationCard
                key={invitation.id}
                invitation={invitation}
                mode="received"
                busy={busy?.id === invitation.id ? busy.action : null}
                onAccept={() => void respond(invitation, "accept")}
                onDecline={() => void respond(invitation, "decline")}
              />
            ))}
          </div>
        )}
      </section>

      {processed.length > 0 && (
        <section className="panel" aria-labelledby="processed-invitations-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">ĐÃ XỬ LÝ</p>
              <h2 id="processed-invitations-heading">Lời mời bạn đã phản hồi ({processed.length})</h2>
            </div>
          </div>
          <div className="team-invitation-list">
            {processed.map((invitation) => (
              <InvitationCard key={invitation.id} invitation={invitation} mode="received" />
            ))}
          </div>
        </section>
      )}

      {data.capabilities.canManageInvitations && (
        <section className="panel" aria-labelledby="sent-invitations-heading">
          <div className="section-header">
            <div>
              <p className="eyebrow">MANAGER / LỜI MỜI ĐÃ GỬI</p>
              <h2 id="sent-invitations-heading">Lời mời đã gửi trong workspace ({data.workspaceInvitations.length})</h2>
            </div>
            <TeamPill tone="violet">Manager</TeamPill>
          </div>

          <form className="team-inline-form" onSubmit={(event) => void submitInvite(event)} noValidate>
            <label className="field">
              Mời tài khoản đã đăng ký (email)
              <input
                type="email"
                value={inviteEmail}
                disabled={inviting}
                placeholder="member@example.com"
                onChange={(event) => {
                  setInviteEmail(event.target.value);
                  setInviteError(null);
                }}
              />
            </label>
            <button type="submit" className="button button-primary" disabled={inviting || !inviteEmail.trim()}>
              <Send size={14} />
              {inviting ? "Đang gửi…" : "Gửi lời mời"}
            </button>
          </form>
          {inviteError && <p className="team-inline-error">{inviteError}</p>}

          {data.workspaceInvitations.length === 0 ? (
            <TeamEmpty
              title="Chưa có lời mời nào"
              description="Lời mời đã gửi trong workspace sẽ xuất hiện tại đây."
              icon="users"
            />
          ) : (
            <div className="team-invitation-list">
              {data.workspaceInvitations.map((invitation) => (
                <InvitationCard
                  key={invitation.id}
                  invitation={invitation}
                  mode="sent"
                  recipientName={recipientNames.get(invitation.invitedUserId)}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
