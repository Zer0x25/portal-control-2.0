import { request as apiRequest } from "./apiClient";

export interface PermissionRouteEntry {
  method: string;
  url: string;
  authenticated: boolean;
  permissions: string[];
  /** Regla contextual que decide el handler (spec 126), si aplica. */
  note?: string;
}

export interface PermissionUsageInfo {
  lastUsedAt: string | null;
  useCount: number;
}

export interface PermissionMatrixData {
  source: "db" | "code";
  permissions: {
    key: string;
    description: string;
    category: string;
    requiresMfa: boolean;
    usage: PermissionUsageInfo;
  }[];
  roles: { key: string; name: string; permissions: string[] }[];
  /** Rutas registradas con el permiso que exige cada una (spec 125). */
  routes: PermissionRouteEntry[];
}

export interface RolePermissionsResult {
  message?: string;
  roleKey: string;
  permissions: string[];
  added: string[];
  removed: string[];
}

interface AdminEnvelope<T> {
  success: boolean;
  data?: T;
  message?: string;
}

export const permissionMatrixService = {
  async getMatrix(): Promise<PermissionMatrixData> {
    const result = await apiRequest<AdminEnvelope<PermissionMatrixData>>({
      method: "GET",
      url: "/api/admin/permissions/matrix",
    });
    return result.data;
  },

  async updateRolePermissions(
    roleKey: string,
    permissions: string[],
  ): Promise<RolePermissionsResult> {
    const result = await apiRequest<AdminEnvelope<RolePermissionsResult>>({
      method: "PUT",
      url: `/api/admin/permissions/roles/${roleKey}`,
      body: { permissions },
    });
    return result.data;
  },
};
