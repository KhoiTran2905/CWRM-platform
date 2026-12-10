import Link from "next/link";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { AppShell, PageHeading } from "@/components/app-shell";
import {
  accessToken,
  backendRequest,
  isWorkspaceManager,
  requireWorkspace,
} from "@/lib/auth/server";
import { collectAllPages, withPageQuery } from "@/lib/team/adapter-helpers";
import type { Team } from "@/lib/team/types";
import { listMilestonesServer } from "@/lib/milestone/server";
import { toMilestoneErrorInfo } from "@/lib/milestone/errors";
import type { MilestonePage } from "@/lib/milestone/contract";
import { MilestoneManager } from "@/components/milestone/milestone-manager";
import "@/components/task-crud.css";

interface TeamItem {
  id: string;
  name: string;
}

interface AccessibleTeamsResult {
  teams: TeamItem[];
  failed: boolean;
}

/**
 * Chỉ tải các team mà caller được phép thấy trong workspace. Dùng lại
 * collectAllPages của module team để không hiển thị thiếu team khi API lỗi.
 */
async function loadAccessibleTeams(
  workspaceId: string,
): Promise<AccessibleTeamsResult> {
  const token = await accessToken();
  if (!token) {
    return { teams: [], failed: true };
  }

  try {
    const teams = await collectAllPages<Team>((page, pageSize) =>
      backendRequest<unknown>(
        withPageQuery(
          `/workspaces/${encodeURIComponent(workspaceId)}/teams`,
          page,
          pageSize,
        ),
        { token },
      ),
    );
    return {
      teams: teams.map((team) => ({ id: team.id, name: team.name })),
      failed: false,
    };
  } catch {
    return { teams: [], failed: true };
  }
}

function firstString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function positiveInt(value: string | string[] | undefined, fallback: number): number {
  const raw = firstString(value);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

// This authenticated page waits for fresh API data before navigation completes.
export const instant = false;

export default async function MilestonesPage(props: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const workspace = await requireWorkspace();
  const search = props.searchParams ? await props.searchParams : {};

  const requestedTeamId = firstString(search.teamId);
  const page = positiveInt(search.page, 1);
  const pageSize = firstString(search.pageSize) === "20" ? 20 : 10;

  const [canManage, teamsResult] = await Promise.all([
    isWorkspaceManager(workspace.id),
    loadAccessibleTeams(workspace.id),
  ]);

  const selectedTeamId =
    teamsResult.teams.find((team) => team.id === requestedTeamId)?.id ??
    teamsResult.teams[0]?.id ??
    null;

  let initialPage: MilestonePage | null = null;
  let initialError = null;

  if (!teamsResult.failed && selectedTeamId) {
    try {
      initialPage = await listMilestonesServer(selectedTeamId, {
        page,
        pageSize,
      });
      if (initialPage.total > 0 && initialPage.items.length === 0 && page > 1) {
        const lastPage = Math.ceil(initialPage.total / initialPage.pageSize);
        initialPage = await listMilestonesServer(selectedTeamId, {
          page: lastPage,
          pageSize,
        });
      }
    } catch (error) {
      initialError = toMilestoneErrorInfo(error);
    }
  }

  return (
    <AppShell>
      <PageHeading
        eyebrow="ĐIỀU HÀNH DỰ ÁN"
        title="Quản lý Milestone"
        description="Theo dõi mốc hoàn thành theo từng team, tiến độ công việc và xác nhận hoàn thành khi mọi công việc đã hoàn thành."
        action={
          <Link className="button button-secondary" href="/tasks">
            <ArrowLeft size={14} />
            <span>Danh sách công việc</span>
          </Link>
        }
      />

      {teamsResult.failed ? (
        <section className="panel task-state-panel" role="alert">
          <div className="task-state-icon">
            <AlertTriangle size={22} />
          </div>
          <div className="task-state-copy">
            <p className="eyebrow">Không tải được dữ liệu team</p>
            <h2>Danh sách team chưa sẵn sàng</h2>
            <p>
              Không thể tải danh sách team bạn có quyền truy cập. Milestone không
              được hiển thị để tránh nhầm với danh sách rỗng.
            </p>
            <div className="button-row task-state-actions">
              <Link className="button button-primary" href="/milestones">
                Thử lại
              </Link>
              <Link className="button button-secondary" href="/tasks">
                ← Danh sách công việc
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <MilestoneManager
          teams={teamsResult.teams}
          initialTeamId={selectedTeamId}
          initialPage={initialPage}
          initialPageSize={pageSize}
          initialError={initialError}
          canManage={canManage}
        />
      )}
    </AppShell>
  );
}
