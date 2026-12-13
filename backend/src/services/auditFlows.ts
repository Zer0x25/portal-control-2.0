import { createAuditFlows } from "../modules/audit";
import { auditService } from "./auditService";
import { securityAuditService } from "./securityAuditService";
import { integrityStatusService } from "./integrityStatusService";
import { streamAuditExport } from "./auditExport";
import { logger } from "../utils/logger";
import { toAuditCategory } from "../utils/auditCategories";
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
  exportJson: (filters) => auditService.getLogsForExport(filters),
  exportStream: streamAuditExport,
});
