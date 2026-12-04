"use client";

import { TeamPage, useTeamPage } from "@/components/team/team-page";
import { CapacityApprovalList, MyCapacityPanel } from "@/components/team/capacity-panel";
import { TeamInfoNote } from "@/components/team/team-ui";

export default function CapacityPage() {
  return (
    <TeamPage
      eyebrow="Tổ chức / Định mức tuần"
      title="Định mức tuần"
      description="Member khai báo số giờ mỗi tuần; Manager duyệt. Chưa khai báo, khai báo 0, chờ duyệt và đã duyệt là bốn trạng thái khác nhau."
    >
      <CapacityContent />
    </TeamPage>
  );
}

function CapacityContent() {
  const { data } = useTeamPage();
  return (
    <div className="team-page-stack">
      <TeamInfoNote>
        <strong>Chờ duyệt không phải đã duyệt.</strong> Giá trị Member khai báo chỉ trở thành định mức chính thức sau khi
        Manager duyệt. Khai báo <strong>0 giờ/tuần</strong> là hợp lệ và khác với <strong>chưa khai báo</strong>.
      </TeamInfoNote>
      <MyCapacityPanel />
      {data.capabilities.canApproveCapacity ? (
        <CapacityApprovalList />
      ) : (
        <section className="panel">
          <p className="eyebrow">QUYỀN TRUY CẬP</p>
          <h2>Chỉ Manager được duyệt định mức</h2>
          <p className="helper-note">
            Tài khoản hiện tại là Member. Bạn có thể khai báo định mức của mình; danh sách chờ duyệt chỉ hiển thị cho
            Manager.
          </p>
        </section>
      )}
    </div>
  );
}
