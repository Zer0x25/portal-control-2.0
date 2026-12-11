import { describe, expect, it, vi } from "vitest";
import type { Employee, TimeRecord } from "../../src/generated/prisma/client";
import type { SchedulingContext } from "../../src/services/schedulingService";

vi.mock("../../src/services/schedulingService", () => ({
  schedulingService: { getEmployeeDailyScheduleInfo: vi.fn().mockResolvedValue(null) },
}));
import { KpiStatsService } from "../../src/services/kpi/KpiStatsService";

// Spec 143: el snapshot mensual agrega todos los tramos del día.
const employee = { id: "e", workdayType: "Normal" } as Employee;
const DATE = "2026-06-16"; // invierno: Chile = UTC-4 (08:00 local = 12:00Z)

const tramo = (overrides: Record<string, unknown>) =>
  ({
    date: DATE,
    employeeId: "e",
    scheduledStartTime: "08:00",
    scheduledEndTime: "16:00",
    scheduledHours: 8,
    scheduledColacionMinutes: 30,
    justification: null,
    ...overrides,
  }) as unknown as TimeRecord;

const dayMetrics = async (records: TimeRecord[]) => {
  const day = new Date(`${DATE}T12:00:00Z`);
  const details = await new KpiStatsService().calculateRangeMetrics(
    employee,
    day,
    day,
    {} as SchedulingContext,
    records,
  );
  return details[0];
};

describe("KPI snapshot multi-tramo (spec 143)", () => {
  it("AC2: dos tramos completados suman worked y la pauta se cuenta una vez", async () => {
    const day = await dayMetrics([
      tramo({ entrada: `${DATE}T12:00:00Z`, salida: `${DATE}T16:00:00Z`, phase: "Completado" }),
      tramo({ entrada: `${DATE}T20:00:00Z`, salida: "2026-06-17T00:00:00Z", phase: "Completado" }),
    ]);

    expect(day.workedHours).toBe(8);
    expect(day.scheduledHours).toBe(8);
    expect(day.overtime).toBe(0);
    expect(day.phase).toBe("Completado");
    expect(day.absenceKind).toBeNull();
  });

  it("AC3: completado + anomalía abierta ⇒ phase AnomaliaManual y solo horas reales", async () => {
    const day = await dayMetrics([
      tramo({ entrada: `${DATE}T12:00:00Z`, salida: `${DATE}T16:00:00Z`, phase: "Completado" }),
      tramo({
        entrada: `${DATE}T20:00:00Z`,
        salida: null,
        phase: "AnomaliaManual",
        justification: JSON.stringify({
          type: "SYSTEM_ANOMALY",
          reason: "AUTO_CLOSE_EXCEEDED_14H",
        }),
      }),
    ]);

    expect(day.phase).toBe("AnomaliaManual");
    expect(day.workedHours).toBe(4);
  });

  it("AC4: fila de permiso + tramo trabajado no cuenta como leave", async () => {
    const day = await dayMetrics([
      tramo({
        entrada: null,
        salida: null,
        phase: null,
        absenceKind: "PermisoEspecial",
      }),
      tramo({ entrada: `${DATE}T12:00:00Z`, salida: `${DATE}T16:00:00Z`, phase: "Completado" }),
    ]);

    expect(day.workedHours).toBe(4);
    expect(day.absenceKind).toBeNull();
    expect(day.phase).toBe("Completado");
    expect(day.status).toBe("Normal");
  });

  it("AC5: colacionMinutes suma las colaciones completas de cada tramo", async () => {
    const day = await dayMetrics([
      tramo({
        entrada: `${DATE}T12:00:00Z`,
        salida: `${DATE}T16:00:00Z`,
        inicioColacion: `${DATE}T14:00:00Z`,
        finColacion: `${DATE}T14:30:00Z`,
        phase: "Completado",
      }),
      tramo({
        entrada: `${DATE}T20:00:00Z`,
        salida: "2026-06-17T00:00:00Z",
        inicioColacion: `${DATE}T22:00:00Z`,
        finColacion: `${DATE}T22:15:00Z`,
        phase: "Completado",
      }),
    ]);

    expect(day.colacionMinutes).toBe(45);
  });

  it("AC6: el atraso se evalúa solo con la primera entrada del día", async () => {
    // El segundo tramo va primero en el arreglo a propósito (orden adverso).
    const day = await dayMetrics([
      tramo({ entrada: `${DATE}T20:00:00Z`, salida: "2026-06-17T00:00:00Z", phase: "Completado" }),
      tramo({ entrada: `${DATE}T12:00:00Z`, salida: `${DATE}T16:00:00Z`, phase: "Completado" }),
    ]);

    expect(day.status).not.toBe("Atraso");
  });
});
