/**
 * Derivación única del estado del día (specs 129–130, ADR-0038).
 *
 * `TimeRecord.status` persistido mezcla fase de marcaje, calidad, ausencia
 * injustificada y ausencia justificada. Este módulo es la ÚNICA fuente de
 * predicados y derivados sobre ese campo: ningún servicio redefine listas de
 * statuses. Los valores legacy pre-migración 2026-02 se normalizan en el borde.
 *
 * Fase 2 (spec 130): `phase`/`absence_kind`/`review_reason`/`resolved_*` son
 * los ejes persistidos; cuando están presentes ganan sobre `status`, y `status`
 * queda como fallback para filas legacy. `status` se elimina en Fase 4.
 */

export const TIME_RECORD_STATUSES = [
  "Laborando",
  "Colacion",
  "Completado",
  "AnomaliaManual",
  "Ausente",
  "Permiso Especial",
  "Vacaciones",
  "Licencia Médica",
  "DiaLibre",
  "SinMarcajeTurnoAsignado",
  "Feriado",
] as const;

export type TimeRecordStatus = (typeof TIME_RECORD_STATUSES)[number];

/** Fase del ciclo de marcaje persistible: `Colacion` se deriva de los timestamps. */
export type DayPhase = "Laborando" | "Completado" | "AnomaliaManual";

/** Motivo de día no trabajado justificado o de planificación (sin marcajes). */
export type AbsenceKind =
  "Vacaciones" | "Licencia Médica" | "Permiso Especial" | "Feriado" | "DiaLibre";

/** Miembro del enum Prisma `AbsenceKind` (identificador sin espacios); el label BD es el canónico. */
export type AbsenceKindDbValue =
  "Vacaciones" | "LicenciaMedica" | "PermisoEspecial" | "Feriado" | "DiaLibre";

/** Motivo por el que una jornada quedó marcada para revisión manual. */
export type ReviewReason =
  "EXCEEDED_14H" | "EXCEEDED_12H" | "BREAK_INCOMPLETE" | "MISSING_EXIT" | "MISSING_ENTRY";

export const ABSENCE_KIND_TO_DB: Readonly<Record<AbsenceKind, AbsenceKindDbValue>> = {
  Vacaciones: "Vacaciones",
  "Licencia Médica": "LicenciaMedica",
  "Permiso Especial": "PermisoEspecial",
  Feriado: "Feriado",
  DiaLibre: "DiaLibre",
};

const DAY_PHASE_SET: ReadonlySet<string> = new Set<DayPhase>([
  "Laborando",
  "Completado",
  "AnomaliaManual",
]);

export const ABSENCE_KIND_STATUSES: readonly AbsenceKind[] = [
  "Vacaciones",
  "Licencia Médica",
  "Permiso Especial",
  "Feriado",
  "DiaLibre",
];

/** Statuses consultables como anomalía (persistida o virtual de cierre). */
export const ANOMALY_STATUSES = ["AnomaliaManual", "SinMarcajeTurnoAsignado"] as const;

/** Únicos statuses de jornada abierta con marcajes: base de las queries de auto-cierre. */
export const OPEN_RECORD_STATUSES = ["Laborando", "Colacion"] as const;

/**
 * Vocabulario API de clocking en vivo (spec 131: 9→7 valores).
 * `en_jornada_post_colacion` se fusiona en `en_jornada`; `fuera`/`no_programado`
 * en `sin_turno`; `jornada_terminada_anomalia` pasa a `anomalia`. Se conserva
 * `ausente` separado de `por_iniciar` (el tablero los cuenta distinto).
 */
export type ClockingStatus =
  "sin_turno" | "por_iniciar" | "en_jornada" | "en_colacion" | "terminada" | "anomalia" | "ausente";

export type AttendanceStatus = "Normal" | "Atraso" | "Ausente" | AbsenceKind;

/** Subconjunto de columnas de un registro necesario para derivar estado. */
export interface DayRecordLike {
  status?: string | null;
  phase?: string | null;
  absenceKind?: string | null;
  reviewReason?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: Date | string | null;
  resolution?: string | null;
  entrada?: string | null;
  inicioColacion?: string | null;
  finColacion?: string | null;
  salida?: string | null;
}

/** Subconjunto de la planificación diaria necesario para derivar asistencia. */
export interface DayScheduleLike {
  isWorkDay?: boolean | null;
  planningStatus?: string | null;
}

const LEGACY_STATUS_ALIASES: Readonly<Record<string, TimeRecordStatus>> = {
  CierreAutomatico: "AnomaliaManual",
  CerradoBySystem: "AnomaliaManual",
  Completo: "Completado",
  Cerrado: "Completado",
  Abierto: "Laborando",
  Permiso: "Permiso Especial",
};

const TIME_RECORD_STATUS_SET: ReadonlySet<string> = new Set(TIME_RECORD_STATUSES);
const ABSENCE_KIND_SET: ReadonlySet<string> = new Set(ABSENCE_KIND_STATUSES);

/**
 * Mapea cualquier valor histórico al vocabulario canónico. Devuelve
 * `undefined` para valores desconocidos: el llamador decide el fallback.
 */
export function normalizeTimeRecordStatus(status?: string | null): TimeRecordStatus | undefined {
  if (!status) return undefined;
  if (TIME_RECORD_STATUS_SET.has(status)) return status as TimeRecordStatus;
  return LEGACY_STATUS_ALIASES[status];
}

export function isTimeRecordStatus(status?: string | null): status is TimeRecordStatus {
  return normalizeTimeRecordStatus(status) !== undefined;
}

/**
 * Fase de marcaje; `null` cuando el día no tiene ciclo de punches (ausencia/plan).
 * La columna `phase` (spec 130) gana sobre el `status` legacy cuando está presente.
 */
export function derivePhase(record?: DayRecordLike | string | null): DayPhase | null {
  if (record !== null && typeof record === "object" && record.phase) {
    return DAY_PHASE_SET.has(record.phase) ? (record.phase as DayPhase) : null;
  }
  const rawStatus = typeof record === "string" ? record : record?.status;
  const status = normalizeTimeRecordStatus(rawStatus);
  if (status === "Laborando" || status === "Colacion") return "Laborando";
  if (status === "Completado") return "Completado";
  if (status === "AnomaliaManual") return "AnomaliaManual";
  return null;
}

/**
 * Motivo de ausencia justificada/de planificación, o `null` si no aplica.
 * Acepta un status suelto o un registro: en ese caso la columna `absence_kind`
 * (miembro Prisma o label canónico) gana; con `phase` presente y kind en null se
 * confía en las columnas y no se deriva desde `status`.
 */
export function deriveAbsenceKind(input?: string | DayRecordLike | null): AbsenceKind | null {
  if (input !== null && typeof input === "object") {
    if (input.absenceKind != null) {
      return absenceKindFromPlanningStatus(input.absenceKind);
    }
    if (input.phase != null) return null;
    return deriveAbsenceKind(input.status);
  }
  const rawStatus: string | undefined = typeof input === "string" ? input : undefined;
  const normalized = normalizeTimeRecordStatus(rawStatus);
  return normalized !== undefined && ABSENCE_KIND_SET.has(normalized)
    ? (normalized as AbsenceKind)
    : null;
}

/** Traduce el `planningStatus` de schedulingRules (variantes sin espacios) al kind canónico. */
export function absenceKindFromPlanningStatus(planningStatus?: string | null): AbsenceKind | null {
  switch (planningStatus) {
    case "Vacaciones":
      return "Vacaciones";
    case "LicenciaMedica":
    case "Licencia Médica":
      return "Licencia Médica";
    case "PermisoEspecial":
    case "Permiso Especial":
    case "Permiso":
      return "Permiso Especial";
    case "Feriado":
      return "Feriado";
    case "DiaLibre":
      return "DiaLibre";
    default:
      return null;
  }
}

/**
 * Spec 143: ejes agregados de un día con múltiples registros (multi-tramo).
 * Con punches manda la fase prioritaria (Laborando > AnomaliaManual >
 * Completado) y el kind es null; sin punches el kind se deriva de la primera
 * fila de ausencia.
 */
export function aggregateDayAxes(rows: readonly DayRecordLike[]): {
  phase: DayPhase | null;
  absenceKind: AbsenceKind | null;
} {
  const hasPunch = rows.some((r) => r.entrada && r.entrada !== "SIN REGISTRO");
  if (!hasPunch) {
    const kindRow = rows.find((r) => deriveAbsenceKind(r) !== null);
    return { phase: null, absenceKind: kindRow ? deriveAbsenceKind(kindRow) : null };
  }
  if (rows.some((r) => derivePhase(r) === "Laborando"))
    return { phase: "Laborando", absenceKind: null };
  if (rows.some((r) => derivePhase(r) === "AnomaliaManual"))
    return { phase: "AnomaliaManual", absenceKind: null };
  if (rows.some((r) => derivePhase(r) === "Completado"))
    return { phase: "Completado", absenceKind: null };
  const firstPunched = rows.find((r) => r.entrada && r.entrada !== "SIN REGISTRO");
  return { phase: derivePhase(firstPunched), absenceKind: null };
}

/**
 * Día no presentado: ausencia injustificada, justificada o sin marcaje con turno.
 * Incluye `Licencia Médica` (omitido por la antigua `ABSENT_LIKE_STATUSES`).
 */
export function isAbsentLikeStatus(status?: string | null): boolean {
  const normalized = normalizeTimeRecordStatus(status);
  return (
    normalized === "Ausente" ||
    normalized === "SinMarcajeTurnoAsignado" ||
    deriveAbsenceKind(status) !== null
  );
}

/** Variante por registro de `isAbsentLikeStatus`: honra las columnas persistidas. */
export function isAbsentLikeRecord(record?: DayRecordLike | null): boolean {
  if (!record) return false;
  if (deriveAbsenceKind(record) !== null) return true;
  if (record.entrada === "SIN REGISTRO") return true;
  const normalized = normalizeTimeRecordStatus(record.status);
  return normalized === "Ausente" || normalized === "SinMarcajeTurnoAsignado";
}

export function isJustifiedAbsenceStatus(status?: string | null): boolean {
  return deriveAbsenceKind(status) !== null;
}

/** Licencias formales (`LeaveRecord.type`): excluye DiaLibre/Feriado de planificación. */
export function isLeaveStatus(status?: string | null): boolean {
  const kind = deriveAbsenceKind(status);
  return kind !== null && kind !== "DiaLibre" && kind !== "Feriado";
}

/**
 * Días materializados por licencias que bloquean un punch nuevo sin marcajes
 * previos; `Feriado` queda fuera a propósito (puede trabajarse: feriado trabajado).
 */
export function isLeaveMaterializedStatus(status?: string | null): boolean {
  const kind = deriveAbsenceKind(status);
  return kind !== null && kind !== "Feriado";
}

export function isSpecialPermitStatus(status?: string | null): boolean {
  return normalizeTimeRecordStatus(status) === "Permiso Especial";
}

export function isOpenRecordStatus(status?: string | null): boolean {
  const normalized = normalizeTimeRecordStatus(status);
  return normalized === "Laborando" || normalized === "Colacion";
}

/** Todo status canónico que no es jornada abierta: cerrado, anómalo o sin marcajes. */
export function isTerminalDayStatus(status?: string | null): boolean {
  return normalizeTimeRecordStatus(status) !== undefined && !isOpenRecordStatus(status);
}

export function isAnomalyStatus(status?: string | null): boolean {
  const normalized = normalizeTimeRecordStatus(status);
  return normalized === "AnomaliaManual" || normalized === "SinMarcajeTurnoAsignado";
}

/** Clocking en vivo desde el registro (sin contexto de planificación). */
export function deriveClockingStatus(record?: DayRecordLike | null): ClockingStatus {
  if (!record) return "sin_turno";
  switch (derivePhase(record)) {
    case "AnomaliaManual":
      return "anomalia";
    case "Completado":
      return "terminada";
    case "Laborando":
      if (record.inicioColacion && !record.finColacion) return "en_colacion";
      if (record.entrada) return "en_jornada";
      return "sin_turno";
    default:
      return "sin_turno";
  }
}

/**
 * Resultado de asistencia evaluado contra el plan.
 * Prioridad: registro (kind/Ausente) > planificación (kind) > atraso > presencia > día laboral.
 */
export function deriveAttendanceStatus(
  record: DayRecordLike,
  schedule: DayScheduleLike | null | undefined,
  isLate: boolean,
): AttendanceStatus | undefined {
  const recordKind = deriveAbsenceKind(record);
  if (recordKind) return recordKind;

  const normalized = normalizeTimeRecordStatus(record.status);
  if (normalized === "Ausente") return "Ausente";

  const planningKind = absenceKindFromPlanningStatus(schedule?.planningStatus);
  if (planningKind) return planningKind;

  if (isLate) return "Atraso";

  if (record.entrada || record.salida || record.inicioColacion || record.finColacion) {
    return "Normal";
  }

  if (schedule?.isWorkDay) return "Ausente";

  return undefined;
}

/**
 * Etiqueta de estado para el detalle diario KPI: traduce los dos outcome con
 * redacción propia y deja pasar las licencias/planificación canónicas.
 */
export function normalizeStateFromTimeRecordStatus(
  input?: string | DayRecordLike | null,
): string | undefined {
  if (input !== null && typeof input === "object") {
    const kind = deriveAbsenceKind(input);
    if (kind) return kind;
    if (derivePhase(input) === "AnomaliaManual") return "Anomalía";
    return normalizeStateFromTimeRecordStatus(input.status);
  }
  const rawStatus: string | undefined = typeof input === "string" ? input : undefined;
  const normalized = normalizeTimeRecordStatus(rawStatus);
  if (!normalized) return undefined;
  if (normalized === "Ausente") return "Ausencia no justificada";
  if (normalized === "AnomaliaManual") return "Anomalía";
  if (normalized === "SinMarcajeTurnoAsignado" || deriveAbsenceKind(normalized) !== null) {
    return normalized;
  }
  return undefined;
}

/**
 * Reconstruye el string histórico de `status` desde los ejes (spec 132).
 * Es el status "computado" de la API tras dropear la columna y el que alimenta
 * el payload de integridad para filas selladas con el valor almacenado.
 * Sin ejes persistidos, conserva el status legacy si el objeto aún lo trae.
 */
export function deriveLegacyStatus(record: DayRecordLike): TimeRecordStatus {
  const legacy = normalizeTimeRecordStatus(record.status);
  if (record.phase == null && record.absenceKind == null && legacy) return legacy;

  const kind = deriveAbsenceKind(record);
  if (kind) return kind;

  const phase = derivePhase(record);
  if (phase === "Laborando") {
    return record.inicioColacion && !record.finColacion ? "Colacion" : "Laborando";
  }
  if (phase) return phase;

  return legacy ?? "Ausente";
}

/** ¿El registro lleva resolución persistida en columnas (spec 130)? */
export function hasResolutionColumns(record?: DayRecordLike | null): boolean {
  if (!record) return false;
  return record.resolvedAt != null || (record.resolution != null && record.resolution !== "");
}

/**
 * Motivo de revisión desde el JSON `justification` histórico (string u objeto).
 * Devuelve `null` si no se reconoce un motivo tipado.
 */
export function reviewReasonFromJustification(
  justification?: string | Record<string, unknown> | null,
): ReviewReason | null {
  if (!justification) return null;
  let doc: Record<string, unknown> | null = null;
  if (typeof justification === "string") {
    try {
      const parsed: unknown = JSON.parse(justification);
      doc =
        parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
    } catch {
      return null;
    }
  } else {
    doc = justification;
  }
  if (!doc) return null;

  const type = typeof doc.type === "string" ? doc.type : undefined;
  const reason = typeof doc.reason === "string" ? doc.reason : undefined;

  if (type === "ExcesoJornada" || reason?.includes("Exceso de Jornada")) return "EXCEEDED_12H";
  switch (reason) {
    case "AUTO_CLOSE_EXCEEDED_14H":
      return "EXCEEDED_14H";
    case "AUTO_CLOSE_END_OF_DAY":
      return "MISSING_EXIT";
    case "BREAK_INCOMPLETE_TIMEOUT":
      return "BREAK_INCOMPLETE";
    case "MISSING_MARK":
      return "MISSING_ENTRY";
    default:
      return null;
  }
}

/** Campos de ejes separados listos para un write Prisma de `TimeRecord` (spec 130). */
export interface DayStatusFields {
  phase: DayPhase | null;
  absenceKind: AbsenceKindDbValue | null;
  reviewReason: ReviewReason | null;
  resolvedBy?: string | null;
  resolvedAt?: Date | null;
  resolution?: string | null;
}

/**
 * Calcula `phase`/`absenceKind`/`reviewReason` (+ resolución opcional) para
 * persistir junto a un `status`. `reviewReason` solo aplica en fase anómala.
 * El llamador asigna el resultado sobre data de create/update/upsert.
 */
export function dayFieldsForStatus(
  status?: string | null,
  justification?: string | Record<string, unknown> | null,
  resolution?: { resolvedBy?: string | null; resolvedAt?: Date | null; resolution?: string | null },
): DayStatusFields {
  const phase = derivePhase(status);
  const kind = deriveAbsenceKind(status);
  const fields: DayStatusFields = {
    phase,
    absenceKind: kind ? ABSENCE_KIND_TO_DB[kind] : null,
    reviewReason: phase === "AnomaliaManual" ? reviewReasonFromJustification(justification) : null,
  };
  if (resolution) {
    fields.resolvedBy = resolution.resolvedBy ?? null;
    fields.resolvedAt = resolution.resolvedAt ?? null;
    fields.resolution = resolution.resolution ?? null;
  }
  return fields;
}
