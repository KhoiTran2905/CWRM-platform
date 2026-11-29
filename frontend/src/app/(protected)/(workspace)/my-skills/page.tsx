"use client";

import { TeamPage } from "@/components/team/team-page";
import { SkillEditor } from "@/components/team/skill-editor";
import { TeamInfoNote } from "@/components/team/team-ui";

export default function MySkillsPage() {
  return (
    <TeamPage
      eyebrow="Tổ chức / Kỹ năng của tôi"
      title="Kỹ năng của tôi"
      description="Tự cập nhật tập kỹ năng trong workspace. Tập rỗng vẫn hợp lệ; kỹ năng không phải quyền hệ thống."
    >
      <div className="team-page-stack">
        <TeamInfoNote>
          Bạn chỉ sửa được tập kỹ năng của chính mình. Nếu dữ liệu kỹ năng vừa được cập nhật ở một phiên khác, trang sẽ
          thông báo và tải lại phiên bản mới nhất trước khi bạn lưu lại.
        </TeamInfoNote>
        <section className="panel">
          <SkillEditor />
        </section>
      </div>
    </TeamPage>
  );
}
