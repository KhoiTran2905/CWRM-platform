"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
export function RequestListRetry({ message }: { message: string }) {
  const router = useRouter(); const [pending, start] = useTransition();
  return <div className="task-alert task-alert-warning" role="alert"><span>{message}</span><button className="button button-secondary" disabled={pending} onClick={() => start(() => router.refresh())}>{pending ? "Đang tải…" : "Thử lại"}</button></div>;
}
