import { describe, expect, it } from "vitest";
import { classifyReviewGroup, groupRecordsByReviewReason } from "./reviewInboxGrouping";
import type { DailyTimeRecord } from "../../../types/index";

const rec = (over: Partial<DailyTimeRecord>): DailyTimeRecord =>
  ({
    id: "r1",
    employeeId: "e1",
    employeeName: "Ana",
    employeePosition: "Operador",
    employeeArea: "Norte",
    employeeWorkdayType: "Normal",
    date: "2026-12-10",
    status: "AnomaliaManual",
    phase: "AnomaliaManual",
    ...over,
  }) as DailyTimeRecord;

describe("reviewInboxGrouping (spec 146)", () => {
  it("clasifica virtuales sin marcaje aunque no traigan ejes", () => {
    expect(
      classifyReviewGroup(rec({ id: "MISSING-e1-2026-12-09", phase: null, status: "Ausente" })),
    ).toBe("SIN_MARCAJE");
    expect(classifyReviewGroup(rec({ id: "MISSING-e1-2026-12-09", phase: undefined }))).toBe(
      "SIN_MARCAJE",
    );
    expect(classifyReviewGroup(rec({ status: "SinMarcajeTurnoAsignado", phase: undefined }))).toBe(
      "SIN_MARCAJE",
    );
  });

  it("usa el reviewReason persistido como grupo", () => {
    expect(classifyReviewGroup(rec({ reviewReason: "BREAK_INCOMPLETE" }))).toBe("BREAK_INCOMPLETE");
    expect(classifyReviewGroup(rec({ reviewReason: "EXCEEDED_14H" }))).toBe("EXCEEDED_14H");
  });

  it("cae a anomalía manual, jornada abierta o por revisar según los ejes", () => {
    expect(classifyReviewGroup(rec({ reviewReason: null }))).toBe("ANOMALIA_MANUAL");
    expect(
      classifyReviewGroup(
        rec({ phase: "Laborando", status: "Laborando", entrada: "2026-12-10T08:00:00Z" }),
      ),
    ).toBe("JORNADA_ABIERTA");
    expect(classifyReviewGroup(rec({ phase: null, absenceKind: null, status: "Ausente" }))).toBe(
      "POR_REVISAR",
    );
  });

  it("agrupa con conteos y ordena por tamaño descendente", () => {
    const groups = groupRecordsByReviewReason([
      rec({ id: "a", reviewReason: "BREAK_INCOMPLETE" }),
      rec({ id: "MISSING-e1-2026-12-09", phase: null }),
      rec({ id: "b", reviewReason: "BREAK_INCOMPLETE" }),
      rec({ id: "c", reviewReason: null }),
    ]);
    expect(groups.map((g) => [g.key, g.records.length])).toEqual([
      ["BREAK_INCOMPLETE", 2],
      ["ANOMALIA_MANUAL", 1],
      ["SIN_MARCAJE", 1],
    ]);
    expect(groups[0].label).toBe("Colación incompleta");
    expect(groups[1].records[0].id).toBe("c");
  });
});
