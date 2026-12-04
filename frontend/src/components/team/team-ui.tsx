"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Info, Inbox, ShieldCheck, Users } from "lucide-react";
import type { CapacityStatus, InvitationStatus, MembershipStatus, WorkspaceRole } from "@/lib/team/types";

export function TeamInfoNote({ children }: { children: ReactNode }) {
  return (
    <div className="team-info-note">
      <Info size={15} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function TeamNotice({
  kind = "info",
  children,
}: {
  kind?: "info" | "success" | "warning" | "error";
  children: ReactNode;
}) {
  return (
    <div className={`team-notice team-notice-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {kind === "error" || kind === "warning" ? <AlertTriangle size={15} aria-hidden="true" /> : <Info size={15} aria-hidden="true" />}
      <div>{children}</div>
    </div>
  );
}

export function TeamEmpty({
  title,
  description,
  icon = "inbox",
}: {
  title: string;
  description: string;
  icon?: "inbox" | "users" | "shield";
}) {
  const Icon = icon === "users" ? Users : icon === "shield" ? ShieldCheck : Inbox;
  return (
    <div className="team-empty">
      <Icon size={22} aria-hidden="true" />
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}

export function TeamPill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "danger" | "violet";
}) {
  return <span className={`team-pill team-pill-${tone}`}>{children}</span>;
}

export function RoleBadge({ role }: { role: WorkspaceRole }) {
  return <TeamPill tone={role === "MANAGER" ? "violet" : "neutral"}>{role === "MANAGER" ? "Manager" : "Member"}</TeamPill>;
}

export function MembershipStatusBadge({ status }: { status: MembershipStatus }) {
  return <TeamPill tone={status === "ACTIVE" ? "success" : "neutral"}>{status === "ACTIVE" ? "Đang hoạt động" : "Không hoạt động"}</TeamPill>;
}

export function InvitationStatusBadge({ status }: { status: InvitationStatus }) {
  const tone = status === "PENDING" ? "warning" : status === "ACCEPTED" ? "success" : "neutral";
  const label = status === "PENDING" ? "Đang chờ" : status === "ACCEPTED" ? "Đã chấp nhận" : "Đã từ chối";
  return <TeamPill tone={tone}>{label}</TeamPill>;
}

export function CapacityStatusBadge({ status }: { status: CapacityStatus }) {
  const tone = status === "APPROVED" ? "success" : status === "PENDING_APPROVAL" ? "warning" : "neutral";
  const label =
    status === "APPROVED" ? "Đã duyệt" : status === "PENDING_APPROVAL" ? "Chờ duyệt" : "Chưa khai báo";
  return <TeamPill tone={tone}>{label}</TeamPill>;
}

export function shortId(value: string): string {
  return value.length > 12 ? `${value.slice(0, 8)}…` : value;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function hoursText(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${value} giờ/tuần`;
}
