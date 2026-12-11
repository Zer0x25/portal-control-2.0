import type { DailyMetric } from "./types";

// Version 3 invalidates clocks previously formatted in the server timezone.
// Version 4 (spec 131) adds per-day phase/absenceKind snapshot fields.
// Version 5 (spec 143) aggregates multi-tramo days (rows summed per day).
const CACHE_VERSION = 5;
export const serializeMonthlyBreakdown = (days: DailyMetric[], sourceRevision: string): string =>
  JSON.stringify({ version: CACHE_VERSION, sourceRevision, days });

const numericFields = [
  "scheduledHours",
  "workedHours",
  "overtime",
  "colacionMinutes",
  "differenceHours",
] as const;
const stringFields = [
  "date",
  "isoDate",
  "dayOfWeek",
  "scheduledShift",
  "actualClocks",
  "status",
] as const;
function isDailyMetric(value: unknown): value is DailyMetric {
  if (!value || typeof value !== "object") return false;
  const day = value as Record<string, unknown>;
  const optionalAxis = (key: string) =>
    day[key] === undefined || day[key] === null || typeof day[key] === "string";
  return (
    numericFields.every((key) => typeof day[key] === "number" && Number.isFinite(day[key])) &&
    stringFields.every((key) => typeof day[key] === "string") &&
    typeof day.isHoliday === "boolean" &&
    (day.justificationType === undefined || typeof day.justificationType === "string") &&
    optionalAxis("phase") &&
    optionalAxis("absenceKind")
  );
}

export function readMonthlyBreakdown(
  raw: string,
  year: number,
  month: number,
  sourceRevision: string,
): DailyMetric[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const envelope = parsed as Record<string, unknown>;
    if (
      envelope.version !== CACHE_VERSION ||
      envelope.sourceRevision !== sourceRevision ||
      !Array.isArray(envelope.days)
    )
      return null;
    const expectedDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (envelope.days.length !== expectedDays) return null;
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    const days: DailyMetric[] = [];
    for (let index = 0; index < expectedDays; index++) {
      const day: unknown = envelope.days[index];
      if (!isDailyMetric(day) || day.isoDate !== `${prefix}-${String(index + 1).padStart(2, "0")}`)
        return null;
      days.push(day);
    }
    return days;
  } catch {
    return null;
  }
}
