import type { AbsenceKind, DailyTimeRecord, DayPhase, ReviewReason } from "../types/index";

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

/** Explicación en lenguaje simple del estado de un día (spec 148). */
export interface DayStateExplanation {
  title: string;
  detail: string;
}

type ExplainableDayRecord = {
  id?: string;
  status?: string;
  phase?: DayPhase | null;
  absenceKind?: AbsenceKind | null;
  reviewReason?: ReviewReason | null;
  resolvedAt?: string | null;
  resolution?: string | null;
  entrada?: string | null;
  inicioColacion?: string | null;
  finColacion?: string | null;
  salida?: string | null;
  clockingStatus?: string | null;
};

const RESOLUTION_EXPLANATIONS: Record<string, DayStateExplanation> = {
  ABSENCE_MARK: {
    title: "Ausencia registrada",
    detail: "Tu supervisor revisó este día y quedó registrado como ausencia.",
  },
  PERMIT_MARK: {
    title: "Permiso especial",
    detail: "Tu supervisor revisó este día y quedó registrado con permiso especial.",
  },
  VACATION_MARK: {
    title: "Vacaciones",
    detail: "Tu supervisor revisó este día y quedó registrado como vacaciones.",
  },
  DAY_OFF_MARK: {
    title: "Día libre",
    detail: "Tu supervisor revisó este día y quedó registrado como día libre.",
  },
  SHIFT_HOURS_ACK: {
    title: "Horas del turno validadas",
    detail: "Tu supervisor validó las horas del turno para este día.",
  },
};

const ABSENCE_EXPLANATIONS: Record<AbsenceKind, DayStateExplanation> = {
  Vacaciones: {
    title: "Vacaciones",
    detail: "Este día quedó registrado como vacaciones, por eso no corresponde marcar.",
  },
  LicenciaMedica: {
    title: "Licencia médica",
    detail: "Este día quedó registrado con licencia médica, por eso no corresponde marcar.",
  },
  PermisoEspecial: {
    title: "Permiso especial",
    detail: "Este día quedó registrado con permiso especial y sin marcaciones de trabajo.",
  },
  Feriado: {
    title: "Feriado",
    detail: "Este día es feriado y quedó sin marcaciones. Si trabajaste, contacta a tu supervisor.",
  },
  DiaLibre: {
    title: "Día libre",
    detail: "Este día quedó registrado como día libre, sin marcaciones.",
  },
};

const REVIEW_EXPLANATIONS: Record<ReviewReason, DayStateExplanation> = {
  BREAK_INCOMPLETE: {
    title: "Colación incompleta",
    detail:
      "Marcaste la salida antes de completar tu colación. La jornada quedó registrada y será revisada por tu supervisor.",
  },
  EXCEEDED_12H: {
    title: "Sobre el máximo de 12 h",
    detail:
      "La jornada superó el máximo de 12 horas y quedó marcada para revisión de tu supervisor.",
  },
  EXCEEDED_14H: {
    title: "Sobre el máximo de 14 h",
    detail:
      "La jornada superó el máximo de 14 horas y quedó marcada para revisión de tu supervisor.",
  },
  MISSING_EXIT: {
    title: "Falta la salida",
    detail: "Este día quedó sin marcación de salida. Tu supervisor debe revisarlo para cerrarlo.",
  },
  MISSING_ENTRY: {
    title: "Falta la entrada",
    detail: "Este día quedó sin marcación de entrada. Tu supervisor debe revisarlo.",
  },
};

/**
 * Explica en lenguaje simple por qué un día está como está, espejando la
 * prioridad del backend: virtual sin marcaje > resuelto > ausencia >
 * motivo de revisión > fase derivada > fallback `Ausente`.
 */
export const explainDayState = (record: ExplainableDayRecord): DayStateExplanation => {
  if (record.id?.startsWith("MISSING-") || record.status === "SinMarcajeTurnoAsignado") {
    return {
      title: "Sin marcaje",
      detail:
        "Tenías un turno asignado este día, pero no se registró ninguna marcación. Tu supervisor debe revisarlo.",
    };
  }

  if (record.resolvedAt || record.resolution) {
    return (
      RESOLUTION_EXPLANATIONS[record.resolution ?? ""] ?? {
        title: "Revisado por tu supervisor",
        detail: "Este día fue revisado por tu supervisor y ya no está pendiente.",
      }
    );
  }

  const absenceKind = deriveRecordAbsenceKind(record);
  if (absenceKind) return ABSENCE_EXPLANATIONS[absenceKind];

  if (record.reviewReason) return REVIEW_EXPLANATIONS[record.reviewReason];

  const phase = deriveRecordPhase(record);
  if (phase === "AnomaliaManual") {
    return {
      title: "Jornada con anomalía",
      detail: "Este registro necesita revisión de tu supervisor antes de cerrar el período.",
    };
  }
  if (phase === "Laborando") {
    if (record.inicioColacion && !record.finColacion) {
      return {
        title: "En colación",
        detail: "Tu colación está en curso. Cuando vuelvas, marca «Fin Colación».",
      };
    }
    if (record.entrada && !record.salida) {
      return {
        title: "En jornada",
        detail: "Tu jornada está en curso. Cuando termines, marca «Fin Jornada».",
      };
    }
    return {
      title: "Por iniciar",
      detail: "Aún no registras tu entrada para este día.",
    };
  }
  if (phase === "Completado") {
    return {
      title: "Jornada terminada",
      detail:
        "Tu jornada quedó registrada de entrada a salida. Si corresponde un nuevo tramo, puedes iniciar otra jornada.",
    };
  }

  // Fallback final: filas cacheadas/sintéticas que solo traen el estado
  // operativo ya derivado en servidor (`clockingStatus`), sin ejes ni status.
  switch (record.clockingStatus) {
    case "en_colacion":
      return {
        title: "En colación",
        detail: "Tu colación está en curso. Cuando vuelvas, marca «Fin Colación».",
      };
    case "en_jornada":
      return {
        title: "En jornada",
        detail: "Tu jornada está en curso. Cuando termines, marca «Fin Jornada».",
      };
    case "terminada":
      return {
        title: "Jornada terminada",
        detail:
          "Tu jornada quedó registrada de entrada a salida. Si corresponde un nuevo tramo, puedes iniciar otra jornada.",
      };
    case "anomalia":
      return {
        title: "Jornada con anomalía",
        detail: "Este registro necesita revisión de tu supervisor antes de cerrar el período.",
      };
    case "por_iniciar":
      return {
        title: "Por iniciar",
        detail: "Aún no registras tu entrada para este día.",
      };
    default:
      break;
  }

  return {
    title: "Ausente",
    detail:
      "Este día no quedó con marcaciones ni con una ausencia registrada. Será revisado por tu supervisor.",
  };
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
