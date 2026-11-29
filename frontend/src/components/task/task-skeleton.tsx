export function TaskListSkeleton() {
  return (
    <section className="panel task-skeleton-panel" aria-busy="true" aria-label="Đang tải danh sách công việc">
      <div className="task-skeleton-toolbar">
        <span className="task-skeleton task-skeleton-line task-skeleton-w-40" />
        <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
      </div>
      <div className="task-skeleton-table">
        {Array.from({ length: 7 }).map((_, index) => (
          <div className="task-skeleton-row" key={index}>
            <span className="task-skeleton task-skeleton-line task-skeleton-w-60" />
            <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
            <span className="task-skeleton task-skeleton-line task-skeleton-w-30" />
            <span className="task-skeleton task-skeleton-line task-skeleton-w-20" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function TaskDetailSkeleton() {
  return (
    <div className="task-skeleton-detail" aria-busy="true" aria-label="Đang tải chi tiết công việc">
      <section className="panel">
        <span className="task-skeleton task-skeleton-line task-skeleton-w-30" />
        <span className="task-skeleton task-skeleton-line task-skeleton-w-70" />
        <span className="task-skeleton task-skeleton-line task-skeleton-w-50" />
      </section>
      <div className="two-column-layout">
        <section className="panel">
          <span className="task-skeleton task-skeleton-line task-skeleton-w-40" />
          <span className="task-skeleton task-skeleton-line task-skeleton-w-80" />
          <span className="task-skeleton task-skeleton-line task-skeleton-w-60" />
        </section>
        <section className="panel">
          <span className="task-skeleton task-skeleton-line task-skeleton-w-40" />
          <span className="task-skeleton task-skeleton-line task-skeleton-w-70" />
          <span className="task-skeleton task-skeleton-line task-skeleton-w-50" />
        </section>
      </div>
    </div>
  );
}

export function TaskFormSkeleton() {
  return (
    <section className="panel task-skeleton-panel" aria-busy="true" aria-label="Đang tải biểu mẫu công việc">
      <span className="task-skeleton task-skeleton-line task-skeleton-w-30" />
      <div className="task-skeleton-form-grid">
        {Array.from({ length: 8 }).map((_, index) => (
          <span className="task-skeleton task-skeleton-line task-skeleton-w-70" key={index} />
        ))}
      </div>
    </section>
  );
}
