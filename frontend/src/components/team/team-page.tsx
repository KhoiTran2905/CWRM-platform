"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AppShell, PageHeading } from "@/components/app-shell";
import { TeamClientError, fetchTeamOverview } from "@/lib/team/client";
import type { TeamOverview } from "@/lib/team/types";

interface TeamPageContextValue {
  data: TeamOverview;
  refresh: () => Promise<void>;
}

const TeamPageContext = createContext<TeamPageContextValue | null>(null);

export function useTeamPage(): TeamPageContextValue {
  const value = useContext(TeamPageContext);
  if (!value) throw new Error("useTeamPage must be used inside TeamPage");
  return value;
}

export function teamErrorMessage(error: unknown): string {
  if (error instanceof TeamClientError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Không tải được dữ liệu Team. Vui lòng thử lại.";
}

export function TeamPage({
  eyebrow,
  title,
  description,
  action,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [data, setData] = useState<TeamOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    fetchTeamOverview()
      .then((next) => {
        if (!active) return;
        setData(next);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(teamErrorMessage(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const refresh = useCallback(async () => {
    try {
      const next = await fetchTeamOverview(); setData(next); setError(null);
    } catch (cause) {
      if (cause instanceof TeamClientError && [401, 403, 404].includes(cause.status)) { setData(null); setError(teamErrorMessage(cause)); }
      throw cause;
    }
  }, []);

  return (
    <AppShell>
      <PageHeading eyebrow={eyebrow} title={title} description={description} action={action} />
      {loading ? (
        <div className="team-loading" aria-live="polite">
          <div className="team-skeleton" />
          <div className="team-skeleton" />
          <div className="team-skeleton" />
        </div>
      ) : error ? (
        <section className="panel team-state-panel" role="alert">
          <p className="eyebrow">KHÔNG TẢI ĐƯỢC DỮ LIỆU</p>
          <h2>Team chưa sẵn sàng</h2>
          <p className="helper-note">{error}</p>
          <div className="button-row">
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setLoading(true);
                setError(null);
                setReloadKey((value) => value + 1);
              }}
            >
              Thử lại
            </button>
          </div>
        </section>
      ) : data ? (
        <TeamPageContext.Provider value={{ data, refresh }}>{children}</TeamPageContext.Provider>
      ) : null}
    </AppShell>
  );
}
