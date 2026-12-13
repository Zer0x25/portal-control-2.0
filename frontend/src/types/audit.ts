import { Syncable } from "./common";

// Espejo de AUDIT_CATEGORIES (backend/src/services/auditCategories.ts, spec 155);
// "SEGURIDAD" se conserva solo para filas históricas previas a la unificación.
export type AuditLogCategory =
  | "AUTH"
  | "OPERATIONS"
  | "USER_MGMT"
  | "DATA"
  | "CONFIG"
  | "SECURITY"
  | "SHIFT_MGMT"
  | "CTRL_HOURS"
  | "CTRL_INTERNO_DB"
  | "SYSTEM"
  | "API"
  | "SYSTEM_ERROR"
  | "AUTH_ERROR"
  | "SEGURIDAD";
export type AuditLogSeverity = "CRITICAL" | "HIGH" | "WARNING" | "INFO" | "LOW";
export type AuditLogOutcome = "SUCCESS" | "FAILURE" | "BLOCKED" | "ERROR";

export interface AuditLog extends Syncable {
  id: string;
  timestamp: string;
  actorUsername: string;
  action: string;
  details?: Record<string, unknown>;
  category?: AuditLogCategory;
  severity?: AuditLogSeverity;
  outcome?: AuditLogOutcome;
  ipAddress?: string;
  targetResource?: string;
}
