import fs from "node:fs";
import path from "node:path";
import { operationRuntime } from "./operationRuntime";
import { createAdminFlows } from "../modules/admin";
import { processAutoClosures, getAutoCloseDiagnosis } from "./autoCloseService";
import { auditService } from "./auditService";
import { toAuditCategory } from "../utils/auditCategories";
import { backupService } from "./backupService";
import { integrityStatusService } from "./integrityStatusService";
import { backupHealthService } from "./backupHealthService";
import { AdminService } from "./AdminService";
import { userService } from "./UserService";
import { AuthService } from "./AuthService";
import { closureValidationService } from "./closureValidationService";
import { systemOperationService } from "./systemOperationService";
import { runtimeControlService } from "./runtimeControlService";
import prisma, { withDirectTransaction } from "./db";
import { createPermissionMatrixService } from "./permissions/permissionMatrixService";
import { permissionRouteIndex } from "../platform/fastify/permissions/routeIndex";

const permissionMatrixService = createPermissionMatrixService({
  client: prisma,
  withTransaction: (fn) => withDirectTransaction(fn),
  audit: (entry) => auditService.log({ ...entry, category: toAuditCategory(entry.category) }),
  // Late-bound: el índice se puebla durante el registro de rutas de la app.
  routeIndex: () => permissionRouteIndex.routes,
});
const flows = createAdminFlows({
  stats: () => AdminService.getSystemStats(),
  diagnosis: getAutoCloseDiagnosis,
  insights: () => AdminService.getSecurityInsights(),
  snapshot: () => integrityStatusService.getSnapshot(),
  autoClose: processAutoClosures,
  accountingClose: (actor) => closureValidationService.triggerAccountingAutoClosureNow(actor),
  audit: (entry) => auditService.log({ ...entry, category: toAuditCategory(entry.category) }),
  resetPassword: (username, password, actor) =>
    userService.forceResetPassword(username, password, actor),
  purge: (input) => AuthService.purgeSessions(input),
  operations: {
    start: (input) => systemOperationService.start(input),
    finish: () => systemOperationService.finish(),
  },
  backup: () => backupService.backupDatabase(),
  inspectBackup: async (backupPath) => ({
    filename: path.basename(backupPath),
    sizeBytes: await fs.promises
      .stat(backupPath)
      .then((s) => s.size)
      .catch(() => undefined),
  }),
  backupSuccess: () => backupHealthService.recordSuccess(),
  backups: () => backupHealthService.getBackups(),
  restore: (filename) => backupService.restoreDatabase(filename),
  invalidate: (input) => AuthService.invalidateAllSessions(input),
  restart: (reason) => runtimeControlService.scheduleRestart(reason),
  permissionMatrix: () => permissionMatrixService.getMatrix(),
  updateRolePermissions: (roleKey, permissions, actor) =>
    permissionMatrixService.updateRolePermissions(roleKey, permissions, actor),
});

export const adminFlows = {
  stats: operationRuntime.wrap(flows.stats),
  diagnosis: operationRuntime.wrap(flows.diagnosis),
  insights: operationRuntime.wrap(flows.insights),
  status: flows.status,
  autoClose: operationRuntime.wrap(flows.autoClose),
  accountingClose: operationRuntime.wrap(flows.accountingClose),
  resetPassword: operationRuntime.wrap(flows.resetPassword),
  purge: operationRuntime.wrap(flows.purge),
  backup: operationRuntime.wrap(flows.backup),
  backups: flows.backups,
  restore: operationRuntime.wrap(flows.restore),
  restart: operationRuntime.wrap(flows.restart),
  permissionMatrix: flows.permissionMatrix,
  updateRolePermissions: operationRuntime.wrap(flows.updateRolePermissions),
};
