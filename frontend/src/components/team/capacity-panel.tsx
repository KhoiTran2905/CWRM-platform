"use client";

import { useState } from "react";
import { Check, Send } from "lucide-react";
import type { MemberCapacity } from "@/lib/team/types";
import { TeamClientError, approveCapacity, declareCapacity } from "@/lib/team/client";
import { isWeeklyHours } from "@/lib/team/validation";
import { useTeamPage } from "./team-page";
import { CapacityStatusBadge, TeamEmpty, TeamNotice, TeamPill, formatDateTime, hoursText } from "./team-ui";

function declaredText(value: number | null): string {
  if (value === null) return "Chưa khai báo";
  return `${value} giờ/tuần (đã khai báo)`;
}

function draftFor(capacity: MemberCapacity | null): string {
  const value = capacity?.declaredWeeklyHours ?? capacity?.approvedWeeklyHours ?? null;
  return value === null ? "" : String(value);
}

export function MyCapacityPanel() {
  const { data, refresh } = useTeamPage();
  const capacity = data.myCapacity;
  const status = capacity?.status ?? "NOT_DECLARED";
  const [notice, setNotice] = useState<{ kind: "success" | "warning"; message: string } | null>(null);
  const key = `${capacity?.version ?? 0}:${capacity?.declaredWeeklyHours ?? "none"}`;

  return (
    <section className="panel team-capacity-card" aria-labelledby="my-capacity-heading">
      <div className="section-header">
        <div>
          <p className="eyebrow">ĐỊNH MỨC TUẦN CỦA TÔI</p>
          <h2 id="my-capacity-heading">Khai báo và theo dõi trạng thái duyệt</h2>
        </div>
        <CapacityStatusBadge status={status} />
      </div>

      <div className="team-capacity-summary">
        <div>
          <span>Khai báo gần nhất</span>
          <strong>{declaredText(capacity?.declaredWeeklyHours ?? null)}</strong>
        </div>
        <div>
          <span>{status === "PENDING_APPROVAL" ? "Giá trị đã duyệt trước đó" : "Giá trị đã duyệt"}</span>
          <strong>{capacity?.approvedWeeklyHours === null || capacity?.approvedWeeklyHours === undefined ? "Chưa có" : hoursText(capacity.approvedWeeklyHours)}</strong>
        </div>
        <div>
          <span>Người duyệt</span>
          <strong>{capacity?.approvedByUserId ? "Manager" : "—"}</strong>
        </div>
        <div>
          <span>Thời điểm duyệt</span>
          <strong>{formatDateTime(capacity?.approvedAt)}</strong>
        </div>
      </div>

      {!notice && status === "PENDING_APPROVAL" && (
        <TeamNotice kind="warning">
          Định mức <strong>{hoursText(capacity?.declaredWeeklyHours ?? null)}</strong> đang <strong>chờ duyệt</strong>. Giá
          trị này chưa phải định mức đã duyệt và chưa được tính là giờ làm việc được xác nhận.
        </TeamNotice>
      )}
      {!notice && status === "NOT_DECLARED" && (
        <TeamNotice kind="info">
          Bạn chưa khai báo định mức tuần. <strong>Chưa khai báo</strong> khác với <strong>khai báo 0 giờ/tuần</strong>.
        </TeamNotice>
      )}
      {!notice && status === "APPROVED" && (
        <TeamNotice kind="success">
          Định mức <strong>{hoursText(capacity?.approvedWeeklyHours ?? null)}</strong> đã được Manager duyệt.
        </TeamNotice>
      )}

      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}

      <MyCapacityForm
        key={key}
        capacity={capacity}
        onSaved={async (hours, result) => {
          try {
            await refresh();
            setNotice({
              kind: "success",
              message:
                result.status === "PENDING_APPROVAL"
                  ? `Đã gửi khai báo ${hours} giờ/tuần. Định mức đang chờ Manager duyệt, chưa được tính là đã duyệt.`
                  : `Đã cập nhật định mức ${hours} giờ/tuần.`,
            });
          } catch {
            setNotice({
              kind: "warning",
              message: `Đã gửi khai báo ${hours} giờ/tuần, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`,
            });
          }
        }}
        onConflict={async () => {
          try {
            await refresh();
            setNotice({
              kind: "warning",
              message: "Định mức đã thay đổi ở phiên khác. Trang đã tải lại dữ liệu mới nhất; vui lòng kiểm tra rồi gửi lại.",
            });
          } catch {
            setNotice({
              kind: "warning",
              message: "Định mức đã thay đổi ở phiên khác, nhưng tải lại dữ liệu mới nhất thất bại. Vui lòng tải lại trang.",
            });
          }
        }}
      />
      <p className="helper-note">
        Khai báo 0 giờ/tuần là hợp lệ và sẽ hiển thị là <strong>đã khai báo 0</strong>. Chỉ trạng thái <strong>đã được Manager duyệt</strong> mới là định
        mức chính thức.
      </p>
    </section>
  );
}

function MyCapacityForm({
  capacity,
  onSaved,
  onConflict,
}: {
  capacity: MemberCapacity | null;
  onSaved: (hours: number, result: MemberCapacity) => Promise<void>;
  onConflict: () => Promise<void>;
}) {
  const version = capacity?.version ?? 0;
  const [draft, setDraft] = useState(draftFor(capacity));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.trim() !== draftFor(capacity);

  async function submit() {
    const hours = Number(draft);
    if (draft.trim() === "" || !isWeeklyHours(hours)) {
      setError("Nhập số giờ mỗi tuần từ 0 đến 168 (tối đa 2 chữ số thập phân). 0 là khai báo hợp lệ.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await declareCapacity({ declaredWeeklyHours: hours, expectedVersion: version });
      await onSaved(hours, result);
    } catch (cause) {
      if (cause instanceof TeamClientError && cause.status === 409) {
        setError("Định mức đã thay đổi ở phiên khác. Trang đã tải lại dữ liệu mới nhất; vui lòng kiểm tra rồi gửi lại.");
        await onConflict();
      } else {
        setError(cause instanceof TeamClientError ? cause.message : "Không gửi được khai báo. Vui lòng thử lại.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && <TeamNotice kind="error">{error}</TeamNotice>}
      <div className="team-capacity-form">
        <label className="field">
          Số giờ mỗi tuần
          <input
            type="number"
            min={0}
            max={168}
            step={0.01}
            inputMode="decimal"
            value={draft}
            disabled={saving}
            placeholder="Ví dụ: 40"
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
          />
        </label>
        <button type="button" className="button button-primary" disabled={saving || !dirty} onClick={() => void submit()}>
          <Send size={14} />
          {saving ? "Đang gửi…" : "Gửi khai báo"}
        </button>
      </div>
    </>
  );
}

function CapacityApprovalRow({
  capacity,
  onNotice,
}: {
  capacity: MemberCapacity;
  onNotice: (kind: "success" | "warning" | "error", message: string) => void;
}) {
  const { refresh } = useTeamPage();
  const [value, setValue] = useState(String(capacity.declaredWeeklyHours ?? capacity.approvedWeeklyHours ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = capacity.displayName || "Thành viên";

  async function approve() {
    const hours = Number(value);
    if (value.trim() === "" || !isWeeklyHours(hours)) {
      setError("Số giờ duyệt phải từ 0 đến 168 (tối đa 2 chữ số thập phân).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await approveCapacity(capacity.userId, { approvedWeeklyHours: hours, expectedVersion: capacity.version });
      try {
        await refresh();
        onNotice("success", `Đã duyệt ${hours} giờ/tuần cho ${name}.`);
      } catch {
        onNotice("warning", `Đã duyệt ${hours} giờ/tuần cho ${name}, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`);
      }
    } catch (cause) {
      const message = cause instanceof TeamClientError ? cause.message : "Không duyệt được định mức. Vui lòng thử lại.";
      setError(message);
      if (
        cause instanceof TeamClientError &&
        (cause.status === 409 || (cause.status === 422 && cause.code === "INVALID_STATE_TRANSITION"))
      ) {
        try {
          await refresh();
          onNotice("warning", "Định mức đã thay đổi ở phiên khác. Trang đã tải lại dữ liệu mới nhất.");
        } catch {
          onNotice("error", "Định mức đã thay đổi ở phiên khác, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.");
        }
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="team-capacity-row">
      <div className="team-capacity-row-main">
        <div className="team-capacity-row-title">
          <strong>{name}</strong>
          <CapacityStatusBadge status={capacity.status} />
        </div>
        <p className="team-member-meta">
          Khai báo: <strong>{declaredText(capacity.declaredWeeklyHours)}</strong> ·{" "}
          {capacity.status === "PENDING_APPROVAL" ? "Đã duyệt trước đó" : "Đã duyệt"}:{" "}
          <strong>{capacity.approvedWeeklyHours === null ? "Chưa có" : hoursText(capacity.approvedWeeklyHours)}</strong>
        </p>
        {capacity.status === "PENDING_APPROVAL" && (
          <div className="team-capacity-approve">
            <label className="field">
              Số giờ duyệt
              <input
                type="number"
                min={0}
                max={168}
                step={0.01}
                value={value}
                disabled={saving}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError(null);
                }}
              />
            </label>
            <button type="button" className="button button-primary" disabled={saving} onClick={() => void approve()}>
              <Check size={14} />
              {saving ? "Đang duyệt…" : "Duyệt"}
            </button>
          </div>
        )}
        {capacity.status === "NOT_DECLARED" && (
          <p className="team-member-meta">Chưa thể duyệt vì thành viên chưa khai báo định mức.</p>
        )}
        {capacity.status === "APPROVED" && (
          <p className="team-member-meta">
            Đã duyệt bởi Manager lúc {formatDateTime(capacity.approvedAt)}.
          </p>
        )}
        {error && <p className="team-inline-error">{error}</p>}
      </div>
    </article>
  );
}

export function CapacityApprovalList() {
  const { data } = useTeamPage();
  const [notice, setNotice] = useState<{ kind: "success" | "warning" | "error"; message: string } | null>(null);
  const pendingCount = data.capacities.filter((entry) => entry.status === "PENDING_APPROVAL").length;

  return (
    <section className="panel" aria-labelledby="capacity-approval-heading">
      <div className="section-header">
        <div>
          <p className="eyebrow">MANAGER / DUYỆT ĐỊNH MỨC</p>
          <h2 id="capacity-approval-heading">Định mức tuần của thành viên ({pendingCount} chờ duyệt)</h2>
        </div>
        <TeamPill tone={pendingCount > 0 ? "warning" : "neutral"}>{data.capacities.length} thành viên</TeamPill>
      </div>

      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}

      {data.capacities.length === 0 ? (
        <TeamEmpty
          title="Chưa có định mức nào"
          description="Khi thành viên khai báo định mức tuần, yêu cầu duyệt sẽ xuất hiện tại đây."
          icon="users"
        />
      ) : (
        <div className="team-capacity-list">
          {data.capacities.map((capacity) => (
            <CapacityApprovalRow
              key={`${capacity.userId}:${capacity.version}`}
              capacity={capacity}
              onNotice={(kind, message) => setNotice({ kind, message })}
            />
          ))}
        </div>
      )}
    </section>
  );
}
