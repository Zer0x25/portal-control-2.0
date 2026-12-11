import { describe, it, expect } from "vitest";
import {
  calculateHoursBetween,
  calculateDailyHours,
  getEmployeeClockingStatus,
} from "./calculations";
import {
  deriveRecordAbsenceKind,
  explainDayState,
  findOpenRecord,
  isAnomalyRecord,
  isOpenRecord,
} from "./recordState";
import { DailyTimeRecord, EmployeeDailyScheduleInfo, Employee } from "../types/index";

// Mock data
const mockEmployee: Employee = {
  id: "EMP-001",
  name: "John Doe",
  position: "Tester",
  area: "QA",
  workdayType: "Full-Time",
  status: "Activo",
  lastModified: 0,
  syncStatus: "synced",
  isDeleted: false,
};
const mockArt22Employee: Employee = { ...mockEmployee, workdayType: "Artículo 22" };

const mockScheduleInfo: EmployeeDailyScheduleInfo = {
  scheduleText: "09:00 - 18:00",
  isWorkDay: true,
  planningStatus: "Programado",
  startTime: "09:00",
  endTime: "18:00",
  hours: 8,
  hasColacion: true,
  colacionMinutes: 60,
};

const mockRecordBase: DailyTimeRecord = {
  id: "REC-001",
  employeeId: "EMP-001",
  employeeName: "John Doe",
  employeePosition: "Tester",
  employeeArea: "QA",
  employeeWorkdayType: "Full-Time",
  date: "2024-01-10",
  status: "Completado",
  lastModified: 0,
  syncStatus: "synced",
  isDeleted: false,
};

describe("calculateHoursBetween", () => {
  it("should calculate the difference for a standard shift", () => {
    expect(calculateHoursBetween("09:00", "18:00", 60)).toBe(8);
  });
  it("should handle overnight shifts correctly", () => {
    expect(calculateHoursBetween("22:00", "06:00", 0)).toBe(8);
  });
  it("should return 0 for invalid inputs", () => {
    expect(calculateHoursBetween(undefined, "18:00")).toBe(0);
    expect(calculateHoursBetween("09:00", undefined)).toBe(0);
    expect(calculateHoursBetween("invalid", "18:00")).toBe(0);
  });
  it("should handle no break time", () => {
    expect(calculateHoursBetween("10:00", "12:00", 0)).toBe(2);
  });
  it("should return a float for partial hours", () => {
    expect(calculateHoursBetween("08:00", "12:30")).toBe(4.5);
  });
});

describe("calculateDailyHours", () => {
  it("should calculate hours for a normal workday", () => {
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      entradaTimestamp: new Date("2024-01-10T09:00:00").getTime(),
      salidaTimestamp: new Date("2024-01-10T18:00:00").getTime(),
      inicioColacionTimestamp: new Date("2024-01-10T13:00:00").getTime(),
      finColacionTimestamp: new Date("2024-01-10T14:00:00").getTime(),
    };
    const { scheduledHours, workedHours, overtimeHours } = calculateDailyHours(
      record,
      mockScheduleInfo,
      mockEmployee,
    );
    expect(scheduledHours).toBe(8);
    expect(workedHours).toBe(8);
    expect(overtimeHours).toBe(0);
  });
  it("should calculate overtime correctly", () => {
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      entradaTimestamp: new Date("2024-01-10T09:00:00").getTime(),
      salidaTimestamp: new Date("2024-01-10T19:30:00").getTime(),
      inicioColacionTimestamp: new Date("2024-01-10T13:00:00").getTime(),
      finColacionTimestamp: new Date("2024-01-10T14:00:00").getTime(),
    };
    const { scheduledHours, workedHours, overtimeHours } = calculateDailyHours(
      record,
      mockScheduleInfo,
      mockEmployee,
    );
    expect(scheduledHours).toBe(8);
    expect(workedHours).toBe(9.5);
    expect(overtimeHours).toBe(1.5);
  });
  it('should handle "Artículo 22" employees', () => {
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      entradaTimestamp: new Date("2024-01-10T09:00:00").getTime(),
      salidaTimestamp: new Date("2024-01-10T20:00:00").getTime(),
    };
    const { scheduledHours, workedHours, overtimeHours } = calculateDailyHours(
      record,
      mockScheduleInfo,
      mockArt22Employee,
    );
    expect(scheduledHours).toBe(0);
    expect(workedHours).toBe(11);
    expect(overtimeHours).toBe(0);
  });
  it("should handle justified absences", () => {
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      justification: { type: "Vacaciones", leaveId: "L-001" },
    };
    const { scheduledHours, workedHours, overtimeHours, justificationType } = calculateDailyHours(
      record,
      mockScheduleInfo,
      mockEmployee,
    );
    expect(scheduledHours).toBe(8);
    expect(workedHours).toBe(0);
    expect(overtimeHours).toBe(0);
    expect(justificationType).toBe("Vacaciones");
  });
  it("should handle unjustified absences", () => {
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      status: "Completado",
      entradaTimestamp: 0,
      salidaTimestamp: 0,
    };
    const { scheduledHours, workedHours, overtimeHours } = calculateDailyHours(
      record,
      mockScheduleInfo,
      mockEmployee,
    );
    expect(scheduledHours).toBe(8);
    expect(workedHours).toBe(0);
    expect(overtimeHours).toBe(0);
  });
  it("should treat a worked holiday as full overtime (if not Sunday)", () => {
    const holidaySchedule: EmployeeDailyScheduleInfo = {
      ...mockScheduleInfo,
      isHoliday: true,
      isWorkDay: true,
    };
    const record: DailyTimeRecord = {
      ...mockRecordBase,
      date: "2024-01-10", // A Wednesday
      entradaTimestamp: new Date("2024-01-10T09:00:00").getTime(),
      salidaTimestamp: new Date("2024-01-10T14:00:00").getTime(), // 5 hours worked
    };
    const { scheduledHours, workedHours, overtimeHours } = calculateDailyHours(
      record,
      holidaySchedule,
      mockEmployee,
    );
    expect(scheduledHours).toBe(0);
    expect(workedHours).toBe(5);
    expect(overtimeHours).toBe(5);
  });
});

describe("getEmployeeClockingStatus", () => {
  it('should return "sin_turno" for null records', () => {
    expect(getEmployeeClockingStatus(null)).toBe("sin_turno");
  });
  it('should return "anomalia" for anomaly statuses', () => {
    expect(getEmployeeClockingStatus({ ...mockRecordBase, status: "AnomaliaManual" })).toBe(
      "anomalia",
    );
  });
  it('should return "terminada" for complete records', () => {
    expect(getEmployeeClockingStatus({ ...mockRecordBase, status: "Completado" })).toBe(
      "terminada",
    );
  });
  it('should return correct statuses for "Laborando" records', () => {
    const baseOpen = { ...mockRecordBase, status: "Laborando" as const };
    expect(getEmployeeClockingStatus({ ...baseOpen, entradaTimestamp: Date.now() })).toBe(
      "en_jornada",
    );
    expect(
      getEmployeeClockingStatus({
        ...baseOpen,
        entradaTimestamp: Date.now(),
        inicioColacionTimestamp: Date.now(),
      }),
    ).toBe("en_colacion");
    expect(
      getEmployeeClockingStatus({
        ...baseOpen,
        entradaTimestamp: Date.now(),
        inicioColacionTimestamp: Date.now(),
        finColacionTimestamp: Date.now(),
      }),
    ).toBe("en_jornada");
  });
  // Spec 137: los ejes persistidos ganan sobre el status computado.
  it("should prefer the persisted phase over the legacy status", () => {
    expect(
      getEmployeeClockingStatus({
        ...mockRecordBase,
        status: "Laborando",
        phase: "Completado",
        entradaTimestamp: Date.now(),
      }),
    ).toBe("terminada");
    expect(
      getEmployeeClockingStatus({
        ...mockRecordBase,
        status: "Completado",
        phase: "AnomaliaManual",
      }),
    ).toBe("anomalia");
  });
  it("should derive from axes alone when the record carries no status", () => {
    const axesOnly = {
      ...mockRecordBase,
      phase: "Laborando" as const,
      entradaTimestamp: Date.now(),
    };
    delete (axesOnly as Partial<DailyTimeRecord>).status;
    expect(getEmployeeClockingStatus(axesOnly as DailyTimeRecord)).toBe("en_jornada");
  });
  it("should apply the anomaly special case from the persisted phase in calculateDailyHours", () => {
    const result = calculateDailyHours(
      {
        ...mockRecordBase,
        status: "Ausente",
        phase: "AnomaliaManual",
        scheduledHours: 8,
        entradaTimestamp: Date.now() - 5 * 60 * 1000,
        salida: undefined,
        salidaTimestamp: undefined,
      },
      mockScheduleInfo,
      mockEmployee,
    );
    expect(result.justificationType).toBe("Sin Marcación de Salida");
    expect(result.workedHours).toBe(8);
  });
});

// Spec 138: predicados de componente por ejes, con fallback por status.
describe("record predicates by axes", () => {
  it("isOpenRecord prefers the persisted phase and falls back to status", () => {
    expect(isOpenRecord({ ...mockRecordBase, status: "Ausente", phase: "Laborando" })).toBe(true);
    expect(isOpenRecord({ ...mockRecordBase, status: "Colacion" })).toBe(true);
    expect(isOpenRecord({ ...mockRecordBase, status: "Laborando", phase: "Completado" })).toBe(
      false,
    );
    expect(isOpenRecord({ ...mockRecordBase, status: "Completado" })).toBe(false);
  });

  it("isAnomalyRecord detects the fused SinMarcaje axes case the API no longer labels", () => {
    expect(
      isAnomalyRecord({
        ...mockRecordBase,
        status: "Ausente",
        phase: null,
        absenceKind: null,
        entrada: "2026-01-10T08:00:00Z",
        resolvedAt: null,
      }),
    ).toBe(true);
    expect(isAnomalyRecord({ ...mockRecordBase, status: "Ausente", phase: "AnomaliaManual" })).toBe(
      true,
    );
  });

  it("isAnomalyRecord excludes resolved and justified-absence records", () => {
    expect(
      isAnomalyRecord({
        ...mockRecordBase,
        status: "Ausente",
        phase: null,
        absenceKind: null,
        entrada: "2026-01-10T08:00:00Z",
        resolvedAt: "2026-01-11T00:00:00Z",
      }),
    ).toBe(false);
    expect(
      isAnomalyRecord({
        ...mockRecordBase,
        status: "Vacaciones",
        phase: null,
        absenceKind: "Vacaciones",
        entrada: "2026-01-10T08:00:00Z",
      }),
    ).toBe(false);
    expect(
      isAnomalyRecord({ ...mockRecordBase, status: "Ausente", phase: null, absenceKind: null }),
    ).toBe(false);
  });

  it("isAnomalyRecord falls back to legacy status when axes are absent", () => {
    expect(isAnomalyRecord({ ...mockRecordBase, status: "SinMarcajeTurnoAsignado" })).toBe(true);
    expect(isAnomalyRecord({ ...mockRecordBase, status: "AnomaliaManual" })).toBe(true);
    expect(isAnomalyRecord({ ...mockRecordBase, status: "Ausente" })).toBe(false);
  });

  it("deriveRecordAbsenceKind prefers the persisted axis and maps legacy status to DbValue", () => {
    expect(deriveRecordAbsenceKind({ absenceKind: "Feriado", status: "Vacaciones" })).toBe(
      "Feriado",
    );
    expect(deriveRecordAbsenceKind({ status: "Licencia Médica" })).toBe("LicenciaMedica");
    expect(deriveRecordAbsenceKind({ status: "Permiso Especial" })).toBe("PermisoEspecial");
    expect(deriveRecordAbsenceKind({ status: "Completado" })).toBeNull();
  });
});

describe("explainDayState (spec 148)", () => {
  it("prioriza la resolución del supervisor por sobre los ejes", () => {
    expect(
      explainDayState({
        phase: null,
        absenceKind: "PermisoEspecial",
        resolvedAt: "2026-01-11T00:00:00Z",
        resolution: "PERMIT_MARK",
      }).title,
    ).toBe("Permiso especial");
    expect(
      explainDayState({ resolvedAt: "2026-01-11T00:00:00Z", resolution: "SHIFT_HOURS_ACK" }).title,
    ).toBe("Horas del turno validadas");
  });

  it("explica ausencias justificadas desde absenceKind y desde el status legacy", () => {
    expect(explainDayState({ absenceKind: "LicenciaMedica", phase: null }).title).toBe(
      "Licencia médica",
    );
    expect(explainDayState({ status: "Vacaciones" }).title).toBe("Vacaciones");
    expect(explainDayState({ absenceKind: "DiaLibre", phase: null }).detail).toContain("día libre");
  });

  it("explica motivos de revisión antes que la fase", () => {
    expect(explainDayState({ phase: "Completado", reviewReason: "BREAK_INCOMPLETE" }).title).toBe(
      "Colación incompleta",
    );
    expect(explainDayState({ phase: "AnomaliaManual", reviewReason: "EXCEEDED_14H" }).title).toBe(
      "Sobre el máximo de 14 h",
    );
    expect(explainDayState({ phase: "AnomaliaManual" }).title).toBe("Jornada con anomalía");
  });

  it("explica el ciclo de marcaje y el multi-tramo", () => {
    expect(
      explainDayState({
        phase: "Laborando",
        entrada: "2026-01-10T08:00:00Z",
        inicioColacion: "2026-01-10T13:00:00Z",
      }).title,
    ).toBe("En colación");
    expect(explainDayState({ phase: "Laborando", entrada: "2026-01-10T08:00:00Z" }).title).toBe(
      "En jornada",
    );
    expect(
      explainDayState({
        phase: "Completado",
        entrada: "2026-01-10T08:00:00Z",
        salida: "2026-01-10T17:00:00Z",
      }).detail,
    ).toContain("nuevo tramo");
  });

  it("cubre virtuales sin marcaje y el fallback ausente sin ejes", () => {
    expect(explainDayState({ id: "MISSING-e1-2026-01-09", status: "Ausente" }).title).toBe(
      "Sin marcaje",
    );
    expect(explainDayState({ status: "SinMarcajeTurnoAsignado" }).title).toBe("Sin marcaje");
    expect(explainDayState({ status: "Ausente", phase: null, absenceKind: null }).title).toBe(
      "Ausente",
    );
    // Filas cacheadas que solo traen el clockingStatus derivado en servidor.
    expect(explainDayState({ clockingStatus: "en_jornada" }).title).toBe("En jornada");
  });
});

describe("findOpenRecord (spec 143)", () => {
  const rec = (over: Record<string, unknown>) => ({ ...mockRecordBase, ...over }) as never;

  it("encuentra la jornada abierta de ayer aunque hoy figure ausente", () => {
    const rows = [
      rec({ id: "today-ausente", date: "2026-12-11", entrada: null, phase: null }),
      rec({
        id: "past-open",
        date: "2026-12-10",
        entrada: "2026-12-10T23:00:00.000Z",
        entradaTimestamp: Date.now() - 12 * 3_600_000,
        salida: null,
        phase: "Laborando",
      }),
    ];
    expect(findOpenRecord(rows)?.id).toBe("past-open");
  });

  it("encuentra una anomalía abierta sin salida", () => {
    const rows = [
      rec({
        id: "anomaly-open",
        entrada: "2026-12-11T14:00:00.000Z",
        entradaTimestamp: Date.now() - 2 * 3_600_000,
        salida: null,
        phase: "AnomaliaManual",
      }),
    ];
    expect(findOpenRecord(rows)?.id).toBe("anomaly-open");
  });

  it("retorna null cuando no hay filas abiertas", () => {
    const rows = [
      rec({
        id: "done",
        entrada: "2026-12-11T12:00:00.000Z",
        salida: "2026-12-11T20:00:00.000Z",
        phase: "Completado",
      }),
    ];
    expect(findOpenRecord(rows)).toBeNull();
  });
});
