/**
 * Taxonomía cerrada de categorías de auditoría y su política de retención
 * (spec 155, ADR-0045). Única definición: la usan los escritores, la extensión
 * Prisma, `auditService` y `MaintenanceService.rotateAuditLogs`. El tipo
 * frontend `AuditLogCategory` espeja esta misma lista.
 */
export const AUDIT_CATEGORIES = [
  "AUTH",
  "OPERATIONS",
  "USER_MGMT",
  "DATA",
  "CONFIG",
  "SECURITY",
  "SHIFT_MGMT",
  "CTRL_HOURS",
  "CTRL_INTERNO_DB",
  "SYSTEM",
  "API",
  "SYSTEM_ERROR",
  "AUTH_ERROR",
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

/** Categoría histórica previa a la unificación con `SECURITY`: solo lectura/purga. */
export const LEGACY_AUDIT_CATEGORIES = ["SEGURIDAD"] as const;

export const ALL_KNOWN_AUDIT_CATEGORIES: readonly string[] = [
  ...AUDIT_CATEGORIES,
  ...LEGACY_AUDIT_CATEGORIES,
];

export function isAuditCategory(value: string): value is AuditCategory {
  return (AUDIT_CATEGORIES as readonly string[]).includes(value);
}

/** Normaliza entradas externas (HTTP): categoría desconocida cae a `DATA`. */
export function toAuditCategory(value: string): AuditCategory {
  return isAuditCategory(value) ? value : "DATA";
}

export const AUDIT_RETENTION_POLICY = {
  legalMonths: 60,
  legalCategories: ["CTRL_HOURS"],
  adminMonths: 3,
  adminCategories: [
    "AUTH",
    "OPERATIONS",
    "USER_MGMT",
    "DATA",
    "CONFIG",
    "SECURITY",
    "SEGURIDAD",
    "SHIFT_MGMT",
  ],
  infraMonths: 2,
  infraCategories: ["SYSTEM", "API", "SYSTEM_ERROR", "AUTH_ERROR", "CTRL_INTERNO_DB"],
  fallbackMonths: 3,
} as const;
