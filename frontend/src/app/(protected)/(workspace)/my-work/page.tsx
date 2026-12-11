import { collectComplete, type CollectedItems } from "@/lib/assignment/pagination";
import Link from "next/link";
import { AppShell, PageHeading } from "@/components/app-shell";
import { MyAssignmentsView } from "@/components/assignment/my-assignments-view";
import {
  toAssignmentErrorInfo,
  type AssignmentErrorInfo,
  type AssignmentPage,
  type OpenWorkRequest,
} from "@/lib/assignment";
import {
  listMyAssignmentsServer,
  listMyOpenWorkRequestsServer,
} from "@/lib/assignment/server";
import { requireWorkspace } from "@/lib/auth/server";
import "@/components/task-crud.css";

// This authenticated page waits for fresh API data before navigation completes.
export const instant = false;

export default async function MyWorkPage() {
  const workspace = await requireWorkspace();

  let assignments: AssignmentPage | null = null;
  let openWorkRequests: CollectedItems<OpenWorkRequest> | null = null;
  let assignmentError: AssignmentErrorInfo | null = null;
  let openWorkError: AssignmentErrorInfo | null = null;

  try {
    assignments = await listMyAssignmentsServer({
      workspaceId: workspace.id,
      page: 1,
      pageSize: 10,
    });
  } catch (error) {
    assignmentError = toAssignmentErrorInfo(error);
  }

  try {
    openWorkRequests = await collectComplete<OpenWorkRequest>((page, pageSize) => listMyOpenWorkRequestsServer({ workspaceId: workspace.id, page, pageSize }));
  } catch (error) {
    openWorkError = toAssignmentErrorInfo(error);
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="Thành viên / Việc của tôi"
        title="Công việc của tôi"
        description="Xem lời giao việc, công việc đã nhận và đơn đăng ký của bạn."
        action={
          <Link className="button button-secondary" href="/open-work">
            Xem việc mở
          </Link>
        }
      />
      <MyAssignmentsView
        workspaceId={workspace.id}
        initialAssignments={assignments}
        initialOpenWorkRequests={openWorkRequests}
        initialError={assignmentError}
        initialOpenWorkError={openWorkError}
      />
    </AppShell>
  );
}
