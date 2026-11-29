"use client";

import { useState, type FormEvent } from "react";
import { Check, Plus, Save } from "lucide-react";
import type { MySkillsResult, TeamOverview } from "@/lib/team/types";
import { TeamClientError, createSkill, saveMySkills } from "@/lib/team/client";
import { parseTrimmedName } from "@/lib/team/validation";
import { useTeamPage } from "./team-page";
import { TeamEmpty, TeamNotice, TeamPill } from "./team-ui";

function sameSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((value) => right.includes(value));
}

export function SkillEditor() {
  const { data, refresh } = useTeamPage();
  const [notice, setNotice] = useState<{ kind: "success" | "warning" | "error"; message: string } | null>(null);
  const key = `${data.mySkills.skillsVersion ?? "locked"}:${[...data.mySkills.skillIds].sort().join(",")}`;

  return (
    <SkillEditorForm
      key={key}
      data={data}
      notice={notice}
      onEdit={() => setNotice(null)}
      onSaved={async (result: MySkillsResult) => {
        try {
          await refresh();
          setNotice({ kind: "success", message: `Đã lưu ${result.skillIds.length} kỹ năng.` });
        } catch {
          setNotice({
            kind: "warning",
            message: `Đã lưu ${result.skillIds.length} kỹ năng, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`,
          });
        }
      }}
      onSkillCreated={async (name: string) => {
        try {
          await refresh();
          setNotice({ kind: "success", message: `Đã thêm kỹ năng "${name}" vào danh mục workspace.` });
        } catch {
          setNotice({
            kind: "warning",
            message: `Đã thêm kỹ năng "${name}", nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.`,
          });
        }
      }}
      onConflict={async () => {
        try {
          await refresh();
          setNotice({
            kind: "warning",
            message: "Tập kỹ năng đã thay đổi ở phiên khác. Trang đã tải lại dữ liệu mới nhất; vui lòng kiểm tra rồi lưu lại.",
          });
        } catch {
          setNotice({
            kind: "error",
            message: "Tập kỹ năng đã thay đổi ở phiên khác, nhưng tải lại dữ liệu thất bại. Vui lòng tải lại trang.",
          });
        }
      }}
      onError={(message) => setNotice({ kind: "error", message })}
    />
  );
}

function SkillEditorForm({
  data,
  notice,
  onEdit,
  onSaved,
  onSkillCreated,
  onConflict,
  onError,
}: {
  data: TeamOverview;
  notice: { kind: "success" | "warning" | "error"; message: string } | null;
  onEdit: () => void;
  onSaved: (result: MySkillsResult) => Promise<void>;
  onSkillCreated: (name: string) => Promise<void>;
  onConflict: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const version = data.mySkills.skillsVersion;
  const locked = version === null;
  const [selected, setSelected] = useState<string[]>(data.mySkills.skillIds);
  const [saving, setSaving] = useState(false);
  const [newSkillName, setNewSkillName] = useState("");
  const [creatingSkill, setCreatingSkill] = useState(false);
  const [skillError, setSkillError] = useState<string | null>(null);
  const dirty = !sameSet(selected, data.mySkills.skillIds);

  function toggle(skillId: string) {
    if (locked) return;
    onEdit();
    setSelected((current) =>
      current.includes(skillId) ? current.filter((value) => value !== skillId) : [...current, skillId],
    );
  }

  async function save() {
    if (version === null) return;
    setSaving(true);
    try {
      const result = await saveMySkills({ skillIds: selected, expectedVersion: version });
      await onSaved(result);
    } catch (cause) {
      if (cause instanceof TeamClientError && cause.status === 409) {
        await onConflict();
      } else {
        onError(cause instanceof TeamClientError ? cause.message : "Không lưu được kỹ năng. Vui lòng thử lại.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function submitCreateSkill(event: FormEvent) {
    event.preventDefault();
    const trimmed = parseTrimmedName(newSkillName, 100);
    if (!trimmed) {
      setSkillError("Tên kỹ năng phải dài từ 1 đến 100 ký tự.");
      return;
    }
    setCreatingSkill(true);
    setSkillError(null);
    try {
      const created = await createSkill({ name: trimmed });
      setNewSkillName("");
      await onSkillCreated(created.name);
    } catch (cause) {
      setSkillError(cause instanceof TeamClientError ? cause.message : "Không tạo được kỹ năng.");
    } finally {
      setCreatingSkill(false);
    }
  }

  return (
    <div className="team-skill-editor">
      <div className="team-skill-toolbar">
        <div>
          <p className="eyebrow">TẬP KỸ NĂNG CỦA TÔI</p>
          <h2>Nhãn năng lực, không phải quyền hệ thống</h2>
        </div>
        <div className="team-skill-count">
          <TeamPill tone={selected.length === 0 ? "neutral" : "info"}>{selected.length} kỹ năng</TeamPill>
        </div>
      </div>

      {locked && (
        <TeamNotice kind="warning">
          Không thể đồng bộ trạng thái kỹ năng hiện tại. Chức năng lưu kỹ năng đang tạm khóa; vui lòng tải lại trang.
        </TeamNotice>
      )}

      {notice && <TeamNotice kind={notice.kind}>{notice.message}</TeamNotice>}

      {data.capabilities.canManageTeam && (
        <div>
          <form className="team-inline-form" onSubmit={(event) => void submitCreateSkill(event)} noValidate>
            <label className="field">
              Manager: Thêm kỹ năng vào workspace
              <input
                type="text"
                value={newSkillName}
                disabled={creatingSkill}
                placeholder="Ví dụ: TypeScript"
                onChange={(event) => {
                  setNewSkillName(event.target.value);
                  setSkillError(null);
                }}
              />
            </label>
            <button type="submit" className="button button-secondary" disabled={creatingSkill || !newSkillName.trim()}>
              <Plus size={14} />
              {creatingSkill ? "Đang thêm…" : "Tạo kỹ năng"}
            </button>
          </form>
          {skillError && <p className="team-inline-error">{skillError}</p>}
        </div>
      )}

      {data.skills.length === 0 ? (
        <TeamEmpty
          title="Workspace chưa có kỹ năng"
          description="Quản trị viên cần tạo danh mục kỹ năng trước khi thành viên có thể chọn."
          icon="shield"
        />
      ) : (
        <div className="team-skill-grid" role="group" aria-label="Chọn kỹ năng của tôi">
          {data.skills.map((skill) => {
            const checked = selected.includes(skill.id);
            return (
              <label className={`team-skill-option ${checked ? "selected" : ""} ${locked ? "locked" : ""}`} key={skill.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={locked || saving}
                  onChange={() => toggle(skill.id)}
                />
                <span className="team-skill-check" aria-hidden="true">
                  {checked && <Check size={13} />}
                </span>
                <span className="team-skill-text">
                  <strong>{skill.name}</strong>
                  {skill.description && <small>{skill.description}</small>}
                </span>
              </label>
            );
          })}
        </div>
      )}

      <div className="team-skill-footer">
        <p className="helper-note">
          Tập rỗng vẫn hợp lệ: bạn có thể bỏ chọn tất cả nếu hiện chưa có kỹ năng phù hợp.
        </p>
        <button
          type="button"
          className="button button-primary"
          disabled={locked || saving || !dirty}
          onClick={() => void save()}
        >
          <Save size={14} />
          {saving ? "Đang lưu…" : "Lưu kỹ năng"}
        </button>
      </div>
    </div>
  );
}
