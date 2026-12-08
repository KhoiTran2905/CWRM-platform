export function isAccessLoss(error: { status?: number } | null | undefined): boolean {
  return Boolean(error && [401, 403, 404].includes(error.status ?? 0));
}
