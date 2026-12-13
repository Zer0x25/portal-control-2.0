import { createAuditFlows, type AuditQuery } from "../modules/audit";
import { requestContext } from "../utils/context";
import { auditService } from "./auditService";
import { securityAuditService } from "./securityAuditService";
import { integrityStatusService } from "./integrityStatusService";
import { streamAuditExport } from "./auditExport";
import { logger } from "../utils/logger";
import { toAuditCategory } from "../utils/auditCategories";
import type { ExcelHttpStream } from "../utils/httpStream";

/** Registra quién exportó el log, con qué filtros y (en JSON) cuántas filas (spec 156). */
async function auditExport(format: string, filters: AuditQuery, count?: number): Promise<void> {
  await auditService.log({
    actorUsername: requestContext.getStore()?.username ?? "SYSTEM",
    action: "AUDIT_EXPORT",
    category: "SECURITY",
    severity: "WARNING",
    details: {
      format,
      ...(count !== undefined ? { count } : {}),
      filters: {
        ...(filters.actor !== undefined ? { actor: filters.actor } : {}),
        ...(filters.action !== undefined ? { action: filters.action } : {}),
        ...(filters.category !== undefined ? { category: filters.category } : {}),
        ...(filters.severity !== undefined ? { severity: filters.severity } : {}),
        ...(filters.outcome !== undefined ? { outcome: filters.outcome } : {}),
        ...(filters.startDate !== undefined ? { startDate: filters.startDate } : {}),
        ...(filters.endDate !== undefined ? { endDate: filters.endDate } : {}),
      },
    },
  });
}

export const auditFlows = createAuditFlows({
  list: (filters) => auditService.getLogs(filters),
  // La categoría viene de HTTP (string libre): se normaliza a la taxonomía cerrada.
  log: (entry) => auditService.log({ ...entry, category: toAuditCategory(entry.category) }),
  cleanup: (months) => auditService.cleanup(months),
  snapshot: () => integrityStatusService.getSnapshot(),
  verify: async () => {
    logger.info("Iniciando verificación manual de integridad");
    await securityAuditService.verifyFullChainIntegrity();
  },
  exportJson: async (filters) => {
    const rows = await auditService.getLogsForExport(filters);
    await auditExport("json", filters, rows.length);
    return rows;
  },
  exportStream: async (sink, filters) => {
    await auditExport(filters.format ?? "csv", filters);
    return streamAuditExport(sink as unknown as ExcelHttpStream, filters);
  },
});
