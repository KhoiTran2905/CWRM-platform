/**
 * Điểm vào an toàn cho client: kiểu dữ liệu, lỗi, validation và client gọi
 * proxy /api/tasks. Không re-export server.ts/backend.ts để tránh kéo
 * next/headers vào bundle trình duyệt.
 */
export * from "./contract";
export * from "./errors";
export * from "./validation";
export * from "./client";
