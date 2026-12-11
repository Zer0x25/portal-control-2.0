export type PunchAction = "ENTRADA" | "INICIO_COLACION" | "FIN_COLACION" | "SALIDA";
export type PunchStatus = "Laborando" | "Colacion" | "Completado" | "AnomaliaManual";

export interface PunchState {
  entrada?: string | null;
  inicioColacion?: string | null;
  finColacion?: string | null;
  salida?: string | null;
  status: string;
}

export interface PunchTransition {
  action: PunchAction;
  nextStatus: PunchStatus;
  updateField: keyof PunchState;
}

/**
 * PURE DOMAIN LOGIC: Determines the next logical step in a punch cycle.
 */
export function determineNextPunchAction(
  currentState: PunchState,
  forcedType?: string,
): PunchTransition {
  // 1. Forced overrides (Manual selection in UI)
  if (forcedType === "entrada") {
    if (currentState.entrada) throw new Error("ALREADY_PUNCHED_IN");
    return {
      action: "ENTRADA",
      nextStatus: "Laborando",
      updateField: "entrada",
    };
  }
  if (forcedType === "inicioColacion") {
    if (!currentState.entrada) throw new Error("NO_ENTRY_RECORDED");
    if (currentState.inicioColacion) throw new Error("ALREADY_BREAK_STARTED");
    return {
      action: "INICIO_COLACION",
      nextStatus: "Colacion",
      updateField: "inicioColacion",
    };
  }
  if (forcedType === "finColacion") {
    if (!currentState.entrada) throw new Error("NO_ENTRY_RECORDED");
    if (!currentState.inicioColacion) throw new Error("NO_BREAK_STARTED");
    if (currentState.finColacion) throw new Error("ALREADY_BREAK_FINISHED");
    return {
      action: "FIN_COLACION",
      nextStatus: "Laborando",
      updateField: "finColacion",
    };
  }
  if (forcedType === "salida") {
    if (!currentState.entrada) throw new Error("NO_ENTRY_RECORDED");
    if (currentState.salida) throw new Error("ALREADY_PUNCHED_OUT");
    return {
      action: "SALIDA",
      nextStatus: "Completado",
      updateField: "salida",
    };
  }

  // 2. Automated Flow (Kiosk / One-button flow)
  if (!currentState.entrada) {
    return {
      action: "ENTRADA",
      nextStatus: "Laborando",
      updateField: "entrada",
    };
  }

  if (!currentState.inicioColacion) {
    return {
      action: "INICIO_COLACION",
      nextStatus: "Colacion",
      updateField: "inicioColacion",
    };
  }

  if (!currentState.finColacion) {
    return {
      action: "FIN_COLACION",
      nextStatus: "Laborando",
      updateField: "finColacion",
    };
  }

  if (!currentState.salida) {
    return {
      action: "SALIDA",
      nextStatus: "Completado",
      updateField: "salida",
    };
  }

  throw new Error("WORKDAY_FINISHED");
}

/**
 * PURE DOMAIN LOGIC: Validates if a record is logically "closed" or needs auto-closure.
 */
export function shouldAutoClose(record: PunchState, thresholdHours: number = 14): boolean {
  if (record.status === "Completado" || record.status === "AnomaliaManual") return false;
  if (!record.entrada) return false;

  const entradaTime = new Date(record.entrada).getTime();
  const now = Date.now();
  const elapsedHours = (now - entradaTime) / (1000 * 60 * 60);

  return elapsedHours >= thresholdHours;
}

/**
 * Spec 141: umbral de exceso de jornada contra la pauta del turno.
 * Sin pauta se conserva el default histórico (12h); con pauta nunca baja de
 * ese piso y suma 2h de tolerancia sobre las horas programadas, para que un
 * turno nocturno pauteado (ej. 12h) no caiga en anomalía por diseño.
 */
export function excessAnomalyThresholdHours(scheduledHours?: number | null): number {
  if (scheduledHours == null || !Number.isFinite(scheduledHours)) return 12;
  return Math.max(12, scheduledHours + 2);
}

/**
 * Spec 141: umbral de auto-cierre contra la pauta del turno. Sin pauta se
 * conserva el default histórico (14h); con pauta suma 4h de tolerancia.
 */
export function autoCloseThresholdHours(scheduledHours?: number | null): number {
  if (scheduledHours == null || !Number.isFinite(scheduledHours)) return 14;
  return Math.max(14, scheduledHours + 4);
}

/**
 * Determines whether exit can be allowed when break is incomplete.
 * Spec 142: sin umbral de tiempo — la salida se permite siempre que exista
 * inicio de colación sin fin y no sea futuro; el caller la marca para
 * revisión (BREAK_INCOMPLETE) en vez de bloquearla.
 */
export function canExitWithIncompleteBreak(
  inicioColacion: string | null | undefined,
  finColacion: string | null | undefined,
  now: Date = new Date(),
): { allowed: boolean; elapsedBreakMinutes: number } {
  if (!inicioColacion || finColacion) return { allowed: false, elapsedBreakMinutes: 0 };

  const breakStartMs = new Date(inicioColacion).getTime();
  if (!Number.isFinite(breakStartMs)) return { allowed: false, elapsedBreakMinutes: 0 };

  const elapsedBreakMs = now.getTime() - breakStartMs;
  const elapsedBreakMinutes = Math.floor(elapsedBreakMs / (1000 * 60));

  return {
    allowed: elapsedBreakMs >= 0,
    elapsedBreakMinutes,
  };
}
