"use client";

export default function ProtectedError({ reset }: { error: Error; reset: () => void }) {
  return <main className="service-error"><h1>Chưa tải được dữ liệu</h1><p>Dịch vụ tạm thời không khả dụng. Vui lòng thử lại sau.</p><button className="button button-primary" onClick={reset}>Thử lại</button></main>;
}
