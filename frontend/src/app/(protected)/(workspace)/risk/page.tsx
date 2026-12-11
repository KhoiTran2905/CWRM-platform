import { Suspense } from "react";
import { AppShell, PageHeading } from "@/components/app-shell";
import { requireWorkspace, isWorkspaceManager } from "@/lib/auth/server";
import { RiskWorkspace } from "@/components/risk/risk-workspace";
import "@/components/risk/risk.css";
import "@/components/task-crud.css";
export default function RiskPage({ searchParams }: { searchParams: Promise<{ taskId?: string }> }) { return <Suspense fallback={<AppShell><PageHeading title="Đang tải rủi ro và cảnh báo" /></AppShell>}><RiskContent searchParams={searchParams} /></Suspense>; }
async function RiskContent({ searchParams }: { searchParams: Promise<{ taskId?: string }> }) { const workspace = await requireWorkspace(); const params = await searchParams; const manager = await isWorkspaceManager(workspace.id); return <AppShell><PageHeading eyebrow="RỦI RO VÀ CẢNH BÁO" title="Theo dõi rủi ro công việc" description="Xem bản đánh giá, bằng chứng và trao đổi riêng với trợ lý trong phạm vi bạn được phép truy cập." /><RiskWorkspace key={`${workspace.id}:${params.taskId ?? "list"}`} workspaceId={workspace.id} isManager={manager} initialTaskId={params.taskId} /></AppShell>; }
