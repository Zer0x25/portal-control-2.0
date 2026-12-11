import type { AbsenceKind, DailyTimeRecord, DayPhase } from "../types/index";

/**
 * Predicados de estado del día por ejes persistidos (specs 137/138/140).
 * Módulo liviano (solo tipos): ningún import runtime, para que las rutas
 * eager (dashboard) no arrastren `calculations` ni `dateUtils` al grafo
 * de chunks inicial.
 *
 * Espeja el `derivePhase` del backend: la fase persistida gana; sin fase,
 * se mapea desde `status` (fallback para registros sintéticos/KPI/cache
 * local que no traen ejes).
 */
export const deriveRecordPhase = (record: {
  phase?: DayPhase | null;
  status?: string;
}): DayPhase | null => {
  if (record.phase) return record.phase;
  switch (record.status) {
    case "Laborando":
    case "Colacion":
      return "Laborando";
    case "Completado":
      return "Completado";
    case "AnomaliaManual":
      return "AnomaliaManual";
    default:
      return null;
  }
};

/**
 * Tipo de ausencia del día: el persistido gana; sin él, se mapea desde el
 * `status` histórico (fallback para filas cacheadas/sintéticas). Devuelve el
 * DbValue del SDK (sin espacios), igual que viaja en la API.
 */
export const deriveRecordAbsenceKind = (record: {
  absenceKind?: AbsenceKind | null;
  status?: string;
}): AbsenceKind | null => {
  if (record.absenceKind) return record.absenceKind;
  switch (record.status) {
    case "Vacaciones":
      return "Vacaciones";
    case "Licencia Médica":
      return "LicenciaMedica";
    case "Permiso Especial":
      return "PermisoEspecial";
    case "Feriado":
      return "Feriado";
    case "DiaLibre":
      return "DiaLibre";
    default:
      return null;
  }
};

/** Jornada abierta: fase persistida `Laborando` (fallback `status` si no hay ejes). */
export const isOpenRecord = (record: { phase?: DayPhase | null; status?: string }): boolean =>
  deriveRecordPhase(record) === "Laborando";

/**
 * Anomalía accionable: espeja la definición backend vigente — fase
 * `AnomaliaManual`, o día con ejes presentes sin fase/kind, sin resolver y
 * con entrada (el ex `SinMarcajeTurnoAsignado`, que la API ya no emite como
 * status desde la spec 132). Sin ejes, fallback por `status` histórico.
 */
export const isAnomalyRecord = (record: DailyTimeRecord): boolean => {
  if (record.phase !== undefined) {
    if (record.phase === "AnomaliaManual") return true;
    return (
      record.phase === null &&
      record.absenceKind == null &&
      !record.resolvedAt &&
      Boolean(record.entrada)
    );
  }
  return record.status === "AnomaliaManual" || record.status === "SinMarcajeTurnoAsignado";
};

/**
 * Spec 143: primera fila abierta (jornada abierta o anomalía abierta sin
 * salida) entre varias — espeja la selección del backend para multi-tramo:
 * la más reciente por entrada gana, sin importar el día.
 */
export const findOpenRecord = (records: readonly DailyTimeRecord[]): DailyTimeRecord | null => {
  const open = records.filter(
    (r) => Boolean(r.entrada && !r.salida) && (isOpenRecord(r) || isAnomalyRecord(r)),
  );
  if (open.length === 0) return null;
  return [...open].sort((a, b) => {
    const bt = b.entradaTimestamp ?? Date.parse(b.entrada ?? "") ?? 0;
    const at = a.entradaTimestamp ?? Date.parse(a.entrada ?? "") ?? 0;
    return (Number.isFinite(bt) ? bt : 0) - (Number.isFinite(at) ? at : 0);
  })[0];
};
