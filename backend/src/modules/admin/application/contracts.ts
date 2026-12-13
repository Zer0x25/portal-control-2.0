import type { AuditCategory } from "../../../services/auditCategories";

export interface AdminActor {
  id?: string;
  username?: string;
}
export interface OperationPort {
  start(input: {
    type: "backup" | "restore" | "reset";
    actorUsername: string;
    maintenanceMode: boolean;
    message: string;
  }): unknown;
  finish(): void | Promise<void>;
}
export interface AdminDependencies {
  stats(): Promise<unknown>;
  diagnosis(): Promise<unknown>;
  insights(): Promise<unknown>;
  snapshot(): unknown;
  autoClose(): Promise<number>;
  accountingClose(actor: string): Promise<{
    applied: boolean;
    closureCandidate: string;
    currentLockDate: string | null;
    expiredPendingCorrections?: number;
  }>;
  audit(entry: {
    actorUsername: string;
    action: string;
    category: AuditCategory;
    severity: string;
    details: Record<string, unknown>;
  }): Promise<void>;
  resetPassword(username: string, password: string, actor: string): Promise<void>;
  purge(input: {
    username?: string;
    currentUserId?: string;
    actorUsername: string;
  }): Promise<{ deletedCount: number; target: string }>;
  operations: OperationPort;
  backup(): Promise<string>;
  inspectBackup?(backupPath: string): Promise<{ filename: string; sizeBytes?: number }>;
  backupSuccess(): void;
  backups(): unknown;
  restore(filename: string): Promise<void>;
  invalidate(input: {
    actorUsername: string;
    reason: string;
    restartRecommended: boolean;
  }): Promise<{ deletedCount: number }>;
  restart(reason: string): void;
  permissionMatrix(): Promise<unknown>;
  updateRolePermissions(
    roleKey: string,
    permissions: string[],
    actor: string,
  ): Promise<{ roleKey: string; permissions: string[]; added: string[]; removed: string[] }>;
}
export interface AdminResponse {
  success: boolean;
  data: Record<string, unknown>;
}
export type AdminRespond = (body: AdminResponse) => void;
