export function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function amount(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : Number(text(value));
  return Number.isFinite(n) ? n : undefined;
}
