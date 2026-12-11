import { describe, expect, it } from "vitest";
import {
  readMonthlyBreakdown,
  serializeMonthlyBreakdown,
} from "../../src/services/kpi/monthlyBreakdown";
const days = (year: number, month: number) =>
  Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => ({
    isoDate: `${year}-${String(month).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`,
    date: "label",
    dayOfWeek: "Monday",
    scheduledShift: "Libre",
    actualClocks: "Sin Marcaje",
    scheduledHours: 0,
    workedHours: 0,
    overtime: 0,
    colacionMinutes: 0,
    differenceHours: 0,
    isHoliday: false,
    status: "Normal",
  }));
describe("Monthly KPI cache contract", () => {
  it.each([
    [2024, 2],
    [2026, 2],
    [2026, 9],
    [2026, 12],
  ])("accepts a full %i-%i", (year, month) => {
    const rows = days(year, month);
    expect(readMonthlyBreakdown(serializeMonthlyBreakdown(rows, "42"), year, month, "42")).toEqual(
      rows,
    );
  });
  it.each(["not-json", "null", "[]", "{}", '{"version":99,"days":[]}'])(
    "rejects legacy/corrupt %s",
    (raw) => {
      expect(readMonthlyBreakdown(raw, 2026, 9, "42")).toBeNull();
    },
  );
  it("rejects an obsolete source generation and previous cache versions", () => {
    const rows = days(2026, 9);
    expect(readMonthlyBreakdown(serializeMonthlyBreakdown(rows, "41"), 2026, 9, "42")).toBeNull();
    for (const version of [1, 2, 3, 4]) {
      expect(
        readMonthlyBreakdown(
          JSON.stringify({ version, sourceRevision: "42", days: rows }),
          2026,
          9,
          "42",
        ),
      ).toBeNull();
    }
  });
  it("persists spec 131 phase/absenceKind snapshot fields per day", () => {
    const rows = days(2026, 9).map((day, index) =>
      index === 0
        ? { ...day, phase: "Completado", absenceKind: null }
        : index === 1
          ? { ...day, phase: null, absenceKind: "Licencia Médica" }
          : day,
    );
    expect(readMonthlyBreakdown(serializeMonthlyBreakdown(rows, "42"), 2026, 9, "42")).toEqual(
      rows,
    );

    const malformed = rows.map((day, i) => (i ? day : { ...day, phase: 3 }));
    expect(
      readMonthlyBreakdown(
        JSON.stringify({ version: 4, sourceRevision: "42", days: malformed }),
        2026,
        9,
        "42",
      ),
    ).toBeNull();
  });
  it("rejects missing, duplicate, wrong-month and malformed days", () => {
    const rows = days(2026, 9);
    for (const invalid of [
      rows.slice(1),
      [...rows.slice(0, -1), rows[0]],
      days(2026, 4),
      rows.map((day, i) => (i ? day : { ...day, workedHours: "8" })),
      rows.map((day, i) => (i ? day : null)),
    ]) {
      expect(
        readMonthlyBreakdown(
          JSON.stringify({ version: 4, sourceRevision: "42", days: invalid }),
          2026,
          9,
          "42",
        ),
      ).toBeNull();
    }
  });
});
