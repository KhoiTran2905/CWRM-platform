"use client";

import { Check, X } from "lucide-react";
import type { WorkspaceInvitation } from "@/lib/team/types";
import { InvitationStatusBadge, formatDateTime } from "./team-ui";

function shortIdentifier(value: string) {
  return value.length > 8 ? value.slice(0, 8) : value;
}

export function InvitationCard({
  invitation,
  mode,
  recipientName,
  busy,
  onAccept,
  onDecline,
}: {
  invitation: WorkspaceInvitation;
  mode: "received" | "sent";
  recipientName?: string;
  busy?: "accept" | "decline" | null;
  onAccept?: () => void;
  onDecline?: () => void;
}) {
  const pending = invitation.status === "PENDING";
  const recipientIdent = shortIdentifier(invitation.invitedUserId);
  return (
    <article className={`team-invitation-card ${pending ? "team-invitation-pending" : ""}`}>
      <div className="team-invitation-main">
        <div className="team-invitation-title-row">
          <div>
            <p className="eyebrow">{mode === "received" ? "LỜI MỜI VÀO WORKSPACE" : "LỜI MỜI ĐÃ GỬI"}</p>
            <h3>{mode === "received" ? invitation.workspaceName : "Lời mời thành viên"}</h3>
          </div>
          <InvitationStatusBadge status={invitation.status} />
        </div>
        {mode === "sent" ? (
          <p className="team-invitation-meta team-invitation-recipient">
            {recipientName ? (
              <>
                Người nhận: <strong>{recipientName}</strong>{" "}
                <span className="team-invitation-recipient-id">
                  (mã <code>{recipientIdent}</code>)
                </span>
              </>
            ) : (
              <>
                Mã người nhận: <code>{recipientIdent}</code>
              </>
            )}
            <span aria-hidden="true"> · </span>
            Gửi lúc {formatDateTime(invitation.createdAt)}
          </p>
        ) : (
          <p className="team-invitation-meta">
            Gửi lúc {formatDateTime(invitation.createdAt)}
          </p>
        )}
      </div>
      {mode === "received" && pending && (
        <div className="team-invitation-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={Boolean(busy)}
            onClick={onAccept}
          >
            <Check size={14} />
            {busy === "accept" ? "Đang chấp nhận…" : "Chấp nhận"}
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={Boolean(busy)}
            onClick={onDecline}
          >
            <X size={14} />
            {busy === "decline" ? "Đang từ chối…" : "Từ chối"}
          </button>
        </div>
      )}
      {mode === "sent" && pending && (
        <p className="team-invitation-waiting">Đang chờ người được mời phản hồi.</p>
      )}
    </article>
  );
}
