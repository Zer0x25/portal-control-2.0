import { describe, expect, it } from "vitest";
import {
  ANOMALY_STATUSES,
  OPEN_RECORD_STATUSES,
  TIME_RECORD_STATUSES,
  absenceKindFromPlanningStatus,
  dayFieldsForStatus,
  deriveAbsenceKind,
  aggregateDayAxes,
  deriveAttendanceStatus,
  deriveClockingStatus,
  deriveLegacyStatus,
  derivePhase,
  hasResolutionColumns,
  isAbsentLikeRecord,
  isAbsentLikeStatus,
  isJustifiedAbsenceStatus,
  isLeaveMaterializedStatus,
  isLeaveStatus,
  isOpenRecordStatus,
  isSpecialPermitStatus,
  isTerminalDayStatus,
  normalizeStateFromTimeRecordStatus,
  normalizeTimeRecordStatus,
  reviewReasonFromJustification,
} from "../../src/domain/dayState";

describe("dayState canonical vocabulary (spec 129)", () => {
  it("defines exactly 11 canonical statuses including Licencia Médica and excluding Permiso", () => {
    expect(TIME_RECORD_STATUSES).toHaveLength(11);
    expect(TIME_RECORD_STATUSES).toContain("Licencia Médica");
    expect(TIME_RECORD_STATUSES).not.toContain("Permiso");
    expect(TIME_RECORD_STATUSES).not.toContain("CierreAutomatico");
  });

  it("normalizes legacy values at the boundary (AC3)", () => {
    expect(normalizeTimeRecordStatus("CierreAutomatico")).toBe("AnomaliaManual");
    expect(normalizeTimeRecordStatus("CerradoBySystem")).toBe("AnomaliaManual");
    expect(normalizeTimeRecordStatus("Completo")).toBe("Completado");
    expect(normalizeTimeRecordStatus("Cerrado")).toBe("Completado");
    expect(normalizeTimeRecordStatus("Abierto")).toBe("Laborando");
    expect(normalizeTimeRecordStatus("Permiso")).toBe("Permiso Especial");
    expect(normalizeTimeRecordStatus("Laborando")).toBe("Laborando");
    expect(normalizeTimeRecordStatus("cualquier-cosa")).toBeUndefined();
    expect(normalizeTimeRecordStatus(null)).toBeUndefined();
    expect(normalizeTimeRecordStatus(undefined)).toBeUndefined();
  });
});

describe("dayState phase and absenceKind derivation (AC4)", () => {
  it("derives phase collapsing Colacion into Laborando", () => {
    expect(derivePhase({ status: "Laborando" })).toBe("Laborando");
    expect(derivePhase({ status: "Colacion" })).toBe("Laborando");
    expect(derivePhase({ status: "Completado" })).toBe("Completado");
    expect(derivePhase({ status: "AnomaliaManual" })).toBe("AnomaliaManual");
    expect(derivePhase({ status: "CierreAutomatico" })).toBe("AnomaliaManual");
  });

  it("returns null phase for day outcomes without punches", () => {
    expect(derivePhase({ status: "Ausente" })).toBeNull();
    expect(derivePhase({ status: "Vacaciones" })).toBeNull();
    expect(derivePhase({ status: "SinMarcajeTurnoAsignado" })).toBeNull();
    expect(derivePhase({ status: null })).toBeNull();
    expect(derivePhase(undefined)).toBeNull();
  });

  it("derives absenceKind only for justified/planning kinds", () => {
    expect(deriveAbsenceKind("Vacaciones")).toBe("Vacaciones");
    expect(deriveAbsenceKind("Licencia Médica")).toBe("Licencia Médica");
    expect(deriveAbsenceKind("Permiso")).toBe("Permiso Especial");
    expect(deriveAbsenceKind("Feriado")).toBe("Feriado");
    expect(deriveAbsenceKind("DiaLibre")).toBe("DiaLibre");
    expect(deriveAbsenceKind("Ausente")).toBeNull();
    expect(deriveAbsenceKind("Completado")).toBeNull();
    expect(deriveAbsenceKind(undefined)).toBeNull();
  });

  it("maps planning statuses (no-space variants) to canonical absence kinds", () => {
    expect(absenceKindFromPlanningStatus("LicenciaMedica")).toBe("Licencia Médica");
    expect(absenceKindFromPlanningStatus("PermisoEspecial")).toBe("Permiso Especial");
    expect(absenceKindFromPlanningStatus("Vacaciones")).toBe("Vacaciones");
    expect(absenceKindFromPlanningStatus("DiaLibre")).toBe("DiaLibre");
    expect(absenceKindFromPlanningStatus("Feriado")).toBe("Feriado");
    expect(absenceKindFromPlanningStatus("Programado")).toBeNull();
    expect(absenceKindFromPlanningStatus("SinTurnoAsignado")).toBeNull();
    expect(absenceKindFromPlanningStatus(undefined)).toBeNull();
  });
});

describe("dayState predicates (AC2, AC3)", () => {
  it("isAbsentLike includes Licencia Médica (regression: old ABSENT_LIKE omitted it)", () => {
    for (const status of [
      "Ausente",
      "DiaLibre",
      "Vacaciones",
      "Permiso Especial",
      "Licencia Médica",
      "Feriado",
      "SinMarcajeTurnoAsignado",
    ]) {
      expect(isAbsentLikeStatus(status), status).toBe(true);
    }
    expect(isAbsentLikeStatus("Laborando")).toBe(false);
    expect(isAbsentLikeStatus("Completado")).toBe(false);
    expect(isAbsentLikeStatus(undefined)).toBe(false);
  });

  it("distinguishes justified absence, leave and materialized leave days", () => {
    expect(isJustifiedAbsenceStatus("Licencia Médica")).toBe(true);
    expect(isJustifiedAbsenceStatus("Ausente")).toBe(false);

    expect(isLeaveStatus("Vacaciones")).toBe(true);
    expect(isLeaveStatus("Licencia Médica")).toBe(true);
    expect(isLeaveStatus("Permiso")).toBe(true);
    expect(isLeaveStatus("DiaLibre")).toBe(false);
    expect(isLeaveStatus("Feriado")).toBe(false);

    expect(isLeaveMaterializedStatus("Vacaciones")).toBe(true);
    expect(isLeaveMaterializedStatus("DiaLibre")).toBe(true);
    expect(isLeaveMaterializedStatus("Feriado")).toBe(false);
    expect(isLeaveMaterializedStatus("Laborando")).toBe(false);
  });

  it("classifies open vs terminal consistently with the query constants", () => {
    expect(isOpenRecordStatus("Laborando")).toBe(true);
    expect(isOpenRecordStatus("Colacion")).toBe(true);
    expect(isOpenRecordStatus("Completado")).toBe(false);
    expect(isTerminalDayStatus("Completado")).toBe(true);
    expect(isTerminalDayStatus("AnomaliaManual")).toBe(true);
    expect(isTerminalDayStatus("Ausente")).toBe(true);
    expect(isTerminalDayStatus("Laborando")).toBe(false);
    expect(OPEN_RECORD_STATUSES).toEqual(["Laborando", "Colacion"]);
    expect(ANOMALY_STATUSES).toEqual(["AnomaliaManual", "SinMarcajeTurnoAsignado"]);
  });

  it("accepts the legacy Permiso alias as special permit", () => {
    expect(isSpecialPermitStatus("Permiso")).toBe(true);
    expect(isSpecialPermitStatus("Permiso Especial")).toBe(true);
    expect(isSpecialPermitStatus("Vacaciones")).toBe(false);
  });
});

describe("dayState derived views (AC4)", () => {
  it("derives clocking status from punches, preserving the API vocabulary", () => {
    expect(deriveClockingStatus(null)).toBe("sin_turno");
    expect(deriveClockingStatus({ status: "Completado" })).toBe("terminada");
    expect(deriveClockingStatus({ status: "AnomaliaManual" })).toBe("anomalia");
    expect(deriveClockingStatus({ status: "CierreAutomatico" })).toBe("anomalia");
    expect(deriveClockingStatus({ status: "Laborando", entrada: "2026-01-01T08:00:00" })).toBe(
      "en_jornada",
    );
    expect(
      deriveClockingStatus({
        status: "Colacion",
        entrada: "2026-01-01T08:00:00",
        inicioColacion: "2026-01-01T13:00:00",
      }),
    ).toBe("en_colacion");
    expect(
      deriveClockingStatus({
        status: "Laborando",
        entrada: "2026-01-01T08:00:00",
        inicioColacion: "2026-01-01T13:00:00",
        finColacion: "2026-01-01T14:00:00",
      }),
    ).toBe("en_jornada");
    expect(deriveClockingStatus({ status: "Ausente" })).toBe("sin_turno");
  });

  it("derives attendance with record > planning > late > presence > workday priority", () => {
    const workday = { isWorkDay: true, planningStatus: "Programado" };

    expect(deriveAttendanceStatus({ status: "Licencia Médica" }, workday, false)).toBe(
      "Licencia Médica",
    );
    expect(deriveAttendanceStatus({ status: "Ausente" }, workday, false)).toBe("Ausente");
    expect(
      deriveAttendanceStatus(
        { status: "Laborando" },
        { isWorkDay: false, planningStatus: "LicenciaMedica" },
        false,
      ),
    ).toBe("Licencia Médica");
    expect(deriveAttendanceStatus({ status: "Laborando", entrada: "x" }, workday, true)).toBe(
      "Atraso",
    );
    expect(deriveAttendanceStatus({ status: "Laborando", entrada: "x" }, workday, false)).toBe(
      "Normal",
    );
    expect(deriveAttendanceStatus({ status: "Laborando" }, workday, false)).toBe("Ausente");
    expect(
      deriveAttendanceStatus(
        { status: "Laborando" },
        { isWorkDay: false, planningStatus: "DiaLibre" },
        false,
      ),
    ).toBe("DiaLibre");
    expect(
      deriveAttendanceStatus(
        { status: "Laborando" },
        { isWorkDay: false, planningStatus: "Programado" },
        false,
      ),
    ).toBeUndefined();
  });

  it("normalizes KPI daily states, canonicalizing the Permiso alias", () => {
    expect(normalizeStateFromTimeRecordStatus("Ausente")).toBe("Ausencia no justificada");
    expect(normalizeStateFromTimeRecordStatus("AnomaliaManual")).toBe("Anomalía");
    expect(normalizeStateFromTimeRecordStatus("CierreAutomatico")).toBe("Anomalía");
    expect(normalizeStateFromTimeRecordStatus("Vacaciones")).toBe("Vacaciones");
    expect(normalizeStateFromTimeRecordStatus("Licencia Médica")).toBe("Licencia Médica");
    expect(normalizeStateFromTimeRecordStatus("Permiso")).toBe("Permiso Especial");
    expect(normalizeStateFromTimeRecordStatus("SinMarcajeTurnoAsignado")).toBe(
      "SinMarcajeTurnoAsignado",
    );
    expect(normalizeStateFromTimeRecordStatus("Laborando")).toBeUndefined();
    expect(normalizeStateFromTimeRecordStatus(undefined)).toBeUndefined();
  });
});

describe("dayState column precedence (spec 130, AC2)", () => {
  it("prefers the phase column over status when present", () => {
    expect(derivePhase({ status: "Laborando", phase: "Completado" })).toBe("Completado");
    expect(derivePhase({ status: "Completado", phase: "Laborando" })).toBe("Laborando");
    expect(derivePhase({ status: "AnomaliaManual", phase: null })).toBe("AnomaliaManual");
    expect(deriveClockingStatus({ status: "Laborando", phase: "Completado" })).toBe("terminada");
    expect(deriveClockingStatus({ status: "Completado", phase: "AnomaliaManual" })).toBe(
      "anomalia",
    );
  });

  it("prefers the absenceKind column (DB member or canonical label) over status", () => {
    expect(deriveAbsenceKind({ status: "Laborando", absenceKind: "LicenciaMedica" })).toBe(
      "Licencia Médica",
    );
    expect(deriveAbsenceKind({ status: "Laborando", absenceKind: "Licencia Médica" })).toBe(
      "Licencia Médica",
    );
    expect(
      deriveAbsenceKind({ status: "Vacaciones", phase: "Laborando", absenceKind: null }),
    ).toBeNull();
    expect(deriveAbsenceKind({ status: "Vacaciones", absenceKind: null })).toBe("Vacaciones");
    expect(
      deriveAttendanceStatus(
        { status: "Laborando", absenceKind: "PermisoEspecial" },
        { isWorkDay: true, planningStatus: "Programado" },
        false,
      ),
    ).toBe("Permiso Especial");
    expect(
      normalizeStateFromTimeRecordStatus({ status: "Laborando", absenceKind: "Vacaciones" }),
    ).toBe("Vacaciones");
  });

  it("isAbsentLikeRecord honors columns and falls back to status", () => {
    expect(isAbsentLikeRecord({ status: "Laborando", absenceKind: "Vacaciones" })).toBe(true);
    expect(isAbsentLikeRecord({ status: "Completado", phase: "Completado" })).toBe(false);
    expect(isAbsentLikeRecord({ status: "Licencia Médica" })).toBe(true);
    expect(isAbsentLikeRecord({ status: "Ausente", phase: null })).toBe(true);
    expect(isAbsentLikeRecord({ status: "Laborando", entrada: "x" })).toBe(false);
  });

  it("detects resolution columns without parsing justification JSON", () => {
    expect(hasResolutionColumns({ resolvedAt: new Date() })).toBe(true);
    expect(hasResolutionColumns({ resolution: "ABSENCE_MARK" })).toBe(true);
    expect(hasResolutionColumns({ resolvedBy: "supervisor" })).toBe(false);
    expect(hasResolutionColumns({ status: "AnomaliaManual" })).toBe(false);
    expect(hasResolutionColumns(undefined)).toBe(false);
  });
});

describe("dayState writer helpers (spec 130, AC3)", () => {
  it("dayFieldsForStatus derives phase and absenceKind (DB member) from status", () => {
    expect(dayFieldsForStatus("Laborando")).toEqual({
      phase: "Laborando",
      absenceKind: null,
      reviewReason: null,
    });
    expect(dayFieldsForStatus("Colacion")?.phase).toBe("Laborando");
    expect(dayFieldsForStatus("Completado")).toEqual({
      phase: "Completado",
      absenceKind: null,
      reviewReason: null,
    });
    expect(dayFieldsForStatus("Vacaciones")).toEqual({
      phase: null,
      absenceKind: "Vacaciones",
      reviewReason: null,
    });
    expect(dayFieldsForStatus("Licencia Médica")?.absenceKind).toBe("LicenciaMedica");
    expect(dayFieldsForStatus("Permiso")?.absenceKind).toBe("PermisoEspecial");
    expect(dayFieldsForStatus("Ausente")).toEqual({
      phase: null,
      absenceKind: null,
      reviewReason: null,
    });
    expect(dayFieldsForStatus(undefined)).toEqual({
      phase: null,
      absenceKind: null,
      reviewReason: null,
    });
  });

  it("dayFieldsForStatus extracts reviewReason from justification and resolution data", () => {
    const autoClose = JSON.stringify({ type: "SYSTEM_ANOMALY", reason: "AUTO_CLOSE_EXCEEDED_14H" });
    expect(dayFieldsForStatus("AnomaliaManual", autoClose)).toEqual({
      phase: "AnomaliaManual",
      absenceKind: null,
      reviewReason: "EXCEEDED_14H",
    });

    const resolvedAt = new Date("2026-01-02T00:00:00.000Z");
    expect(
      dayFieldsForStatus("Completado", null, {
        resolvedBy: "supervisor1",
        resolvedAt,
        resolution: "SHIFT_HOURS_ACK",
      }),
    ).toEqual({
      phase: "Completado",
      absenceKind: null,
      reviewReason: null,
      resolvedBy: "supervisor1",
      resolvedAt,
      resolution: "SHIFT_HOURS_ACK",
    });
  });

  it("deriveLegacyStatus reconstructs the historical status string from axes (spec 132)", () => {
    expect(deriveLegacyStatus({ phase: "Laborando", entrada: "2026-01-01T08:00:00" })).toBe(
      "Laborando",
    );
    expect(
      deriveLegacyStatus({
        phase: "Laborando",
        inicioColacion: "2026-01-01T13:00:00",
        finColacion: null,
      }),
    ).toBe("Colacion");
    expect(
      deriveLegacyStatus({
        phase: "Laborando",
        inicioColacion: "2026-01-01T13:00:00",
        finColacion: "2026-01-01T14:00:00",
      }),
    ).toBe("Laborando");
    expect(deriveLegacyStatus({ phase: "Completado" })).toBe("Completado");
    expect(deriveLegacyStatus({ phase: "AnomaliaManual" })).toBe("AnomaliaManual");
    expect(deriveLegacyStatus({ absenceKind: "LicenciaMedica" })).toBe("Licencia Médica");
    expect(deriveLegacyStatus({ absenceKind: "PermisoEspecial" })).toBe("Permiso Especial");
    expect(deriveLegacyStatus({ absenceKind: "DiaLibre" })).toBe("DiaLibre");
    expect(deriveLegacyStatus({ phase: null, absenceKind: null })).toBe("Ausente");
    expect(deriveLegacyStatus({})).toBe("Ausente");
    // Sin ejes persistidos: cae al status legacy si viene en el objeto.
    expect(deriveLegacyStatus({ status: "Vacaciones" })).toBe("Vacaciones");
    expect(deriveLegacyStatus({ status: "Colacion", entrada: "x" })).toBe("Colacion");
  });

  it("isAbsentLikeRecord treats SIN REGISTRO rows without axes as absent-like", () => {
    expect(isAbsentLikeRecord({ phase: null, absenceKind: null, entrada: "SIN REGISTRO" })).toBe(
      true,
    );
    expect(isAbsentLikeRecord({ phase: "Completado", entrada: "2026-01-01T08:00:00" })).toBe(false);
  });

  it("reviewReasonFromJustification maps known reasons and ignores the rest", () => {
    expect(reviewReasonFromJustification({ reason: "AUTO_CLOSE_EXCEEDED_14H" })).toBe(
      "EXCEEDED_14H",
    );
    expect(reviewReasonFromJustification({ reason: "AUTO_CLOSE_END_OF_DAY" })).toBe("MISSING_EXIT");
    expect(reviewReasonFromJustification({ reason: "BREAK_INCOMPLETE_TIMEOUT" })).toBe(
      "BREAK_INCOMPLETE",
    );
    expect(reviewReasonFromJustification({ type: "ExcesoJornada" })).toBe("EXCEEDED_12H");
    expect(reviewReasonFromJustification('{"reason":"MISSING_MARK"}')).toBe("MISSING_ENTRY");
    expect(reviewReasonFromJustification('{"reason":"ABSENCE_DETECTED"}')).toBeNull();
    expect(reviewReasonFromJustification("no-json")).toBeNull();
    expect(reviewReasonFromJustification(null)).toBeNull();
    expect(reviewReasonFromJustification(undefined)).toBeNull();
  });
});

describe("aggregateDayAxes (spec 143, AC8)", () => {
  const punched = (phase: string) => ({
    phase,
    absenceKind: null,
    entrada: "2026-12-11T11:00:00.000Z",
    salida: phase === "Laborando" ? null : "2026-12-11T20:00:00.000Z",
  });

  it("prioriza Laborando sobre anomalía y completado cuando hay punches", () => {
    expect(
      aggregateDayAxes([punched("Completado"), punched("AnomaliaManual"), punched("Laborando")]),
    ).toEqual({ phase: "Laborando", absenceKind: null });
  });

  it("prioriza anomalía sobre completado cuando no hay jornada abierta", () => {
    expect(aggregateDayAxes([punched("Completado"), punched("AnomaliaManual")])).toEqual({
      phase: "AnomaliaManual",
      absenceKind: null,
    });
  });

  it("dos tramos completados agregan Completado sin kind", () => {
    expect(aggregateDayAxes([punched("Completado"), punched("Completado")])).toEqual({
      phase: "Completado",
      absenceKind: null,
    });
  });

  it("con punches ignora la fila de permiso (kind null) aunque exista", () => {
    expect(
      aggregateDayAxes([
        { phase: null, absenceKind: "PermisoEspecial", entrada: null, salida: null },
        punched("Completado"),
      ]),
    ).toEqual({ phase: "Completado", absenceKind: null });
  });

  it("sin punches deriva el kind de la fila de ausencia", () => {
    expect(
      aggregateDayAxes([{ phase: null, absenceKind: "Vacaciones", entrada: null, salida: null }]),
    ).toEqual({ phase: null, absenceKind: "Vacaciones" });
  });

  it("sin filas ni punches no inventa estado", () => {
    expect(aggregateDayAxes([])).toEqual({ phase: null, absenceKind: null });
    expect(
      aggregateDayAxes([{ phase: null, absenceKind: null, entrada: null, salida: null }]),
    ).toEqual({ phase: null, absenceKind: null });
  });
});
