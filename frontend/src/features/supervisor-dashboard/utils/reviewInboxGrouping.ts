import { deriveRecordPhase, isOpenRecord } from "../../../utils/recordState";
import type { DailyTimeRecord, ReviewReason } from "../../../types/index";

/** Grupo de revisión de la bandeja (spec 146): motivo visible para el supervisor. */
export type ReviewGroupKey =
  ReviewReason | "SIN_MARCAJE" | "ANOMALIA_MANUAL" | "JORNADA_ABIERTA" | "POR_REVISAR";

export interface ReviewGroup<T> {
  key: ReviewGroupKey;
  label: string;
  records: T[];
}

export const REVIEW_GROUP_LABELS: Record<ReviewGroupKey, string> = {
  SIN_MARCAJE: "Sin marcaje",
  EXCEEDED_14H: "Exceso sobre 14 h",
  EXCEEDED_12H: "Exceso sobre 12 h",
  BREAK_INCOMPLETE: "Colación incompleta",
  MISSING_EXIT: "Falta salida",
  MISSING_ENTRY: "Falta entrada",
  ANOMALIA_MANUAL: "Anomalía manual",
  JORNADA_ABIERTA: "Jornada abierta excedida",
  POR_REVISAR: "Por revisar",
};

type ClassifiableRecord = Pick<DailyTimeRecord, "id" | "status"> &
  Partial<Pick<DailyTimeRecord, "phase" | "absenceKind" | "reviewReason" | "entrada" | "salida">>;

/**
 * Clasifica un registro anómalo en su grupo de revisión. Las virtuales
 * `MISSING-*` y el status histórico `SinMarcajeTurnoAsignado` no tienen fila
 * ni ejes: caen en "Sin marcaje" aunque el backend ya no emita ese status.
 */
export const classifyReviewGroup = (record: ClassifiableRecord): ReviewGroupKey => {
  if (record.id.startsWith("MISSING-") || record.status === "SinMarcajeTurnoAsignado") {
    return "SIN_MARCAJE";
  }
  if (record.reviewReason) return record.reviewReason;
  if (deriveRecordPhase(record) === "AnomaliaManual") return "ANOMALIA_MANUAL";
  if (isOpenRecord(record) && record.entrada && !record.salida) return "JORNADA_ABIERTA";
  return "POR_REVISAR";
};

/** Agrupa registros por motivo, ordenando los grupos por conteo descendente. */
export const groupRecordsByReviewReason = <T extends ClassifiableRecord>(
  records: readonly T[],
): ReviewGroup<T>[] => {
  const byKey = new Map<ReviewGroupKey, T[]>();
  for (const record of records) {
    const key = classifyReviewGroup(record);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(record);
    else byKey.set(key, [record]);
  }
  return [...byKey.entries()]
    .map(([key, groupRecords]) => ({
      key,
      label: REVIEW_GROUP_LABELS[key],
      records: groupRecords,
    }))
    .sort((a, b) => b.records.length - a.records.length || a.label.localeCompare(b.label));
};
