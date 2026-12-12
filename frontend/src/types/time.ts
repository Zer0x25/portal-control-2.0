import { Syncable } from "./common";
import { Justification } from "./scheduling";
import { ClockingStatus } from "./ui";
import type { components } from "./api-schema";

export type TimeRecordField = "entrada" | "inicioColacion" | "finColacion" | "salida";
// Spec 137: unica fuente = SDK generado (backend), sin uniones literales duplicadas.
export type TimeRecordStatus = components["schemas"]["TimeRecordStatus"];

export interface DailyTimeRecord extends Syncable {
  id: string;
  employeeId: string;
  employeeName: string;
  employeePosition: string;
  employeeArea: string;
  employeeWorkdayType: string;
  employeeRut?: string | null;
  date: string; // YYYY-MM-DD
  status: TimeRecordStatus;
  phase?: DayPhase | null;
  absenceKind?: AbsenceKind | null;
  reviewReason?: ReviewReason | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  resolution?: string | null;
  entrada?: string; // ISO-like datetime string
  inicioColacion?: string;
  finColacion?: string;
  salida?: string;
  entradaTimestamp?: number | null;
  inicioColacionTimestamp?: number | null;
  finColacionTimestamp?: number | null;
  salidaTimestamp?: number | null;
  scheduledStartTime?: string;
  scheduledEndTime?: string;
  scheduledHours?: number;
  scheduledColacionMinutes?: number;
  shiftPatternId?: string;
  shiftPatternName?: string;
  justification?: Justification | null;
  source?: "SELF_SERVICE" | "OPERATOR" | "KIOSK" | "KIOSK_BACKEND" | "WEB";
}

export type AttendanceStatus = components["schemas"]["AttendanceStatus"];

/**
 * Ejes persistidos del estado del día (spec 134): declarados en
 * `AttendanceRecordResponse` del SDK. `absenceKind` viaja en DbValue
 * (sin espacios), tal como persiste en BD.
 */
export type DayPhase = components["schemas"]["DayPhase"];

export type AbsenceKind = components["schemas"]["AbsenceKind"];

export type ReviewReason = components["schemas"]["ReviewReason"];

export interface AttendanceRecord extends DailyTimeRecord {
  workedHours?: number;
  overtimeHours?: number;
  isDayOffWorked?: boolean;
  clockingStatus?: ClockingStatus;
  attendanceStatus?: AttendanceStatus;
  isLate?: boolean;
  lateMinutes?: number;
}

export interface CorrectionRequest extends Syncable {
  id: string;
  employeeId: string;
  timeRecordId: string;
  recordField: TimeRecordField;
  originalValue: string | undefined;
  requestedValue: string;
  reason: string;
  attachment?: {
    filename: string;
    mimeType: string;
    data: string;
  };
  status: "pending" | "approved" | "rejected";
  timeRecordDate?: string | null;
  isRecordLocked?: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
  createdAt: number;
  rejectionReason?: string;
}

export interface CorrectionHistoryEvent {
  id: string;
  timestamp: string;
  actorUsername: string;
  action: "CORRECTION_REQUEST_CREATED" | "CORRECTION_REQUEST_STATUS_UPDATED" | string;
  category: string;
  details?: {
    requestId?: string;
    previousStatus?: string;
    newStatus?: string;
    rejectionReason?: string | null;
    status?: string;
    source?: string;
    [key: string]: unknown;
  };
}
