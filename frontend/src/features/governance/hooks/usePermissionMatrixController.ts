import { useCallback, useEffect, useMemo, useState } from "react";
import {
  permissionMatrixService,
  type PermissionMatrixData,
  type PermissionRouteEntry,
} from "../../../services/permissionMatrixService";
import { useToasts } from "../../../hooks/useToasts";
import { logger } from "../../../utils/logger";

export interface PermissionDiff {
  added: string[];
  removed: string[];
}

export type PermissionFilter = "all" | "read" | "write" | "sensitive";
export type PermissionViewMode = "matrix" | "routes";
export type RouteKind = "read" | "write";

export type PermissionMeta = PermissionMatrixData["permissions"][number];

export interface PermissionRouteRow {
  method: string;
  url: string;
  kind: RouteKind;
  authenticated: boolean;
  permissions: string[];
  roles: string[];
  note?: string;
}

export interface PermissionDiffDetail {
  key: string;
  description: string;
  routeCount: number;
}

export function routeKind(method: string): RouteKind {
  const upper = method.toUpperCase();
  return upper === "GET" || upper === "HEAD" || upper === "OPTIONS" ? "read" : "write";
}

export function buildRoutesByPermission(
  routes: PermissionRouteEntry[],
): Record<string, PermissionRouteEntry[]> {
  const byPermission: Record<string, PermissionRouteEntry[]> = {};
  for (const route of routes) {
    for (const permission of route.permissions) {
      const list = byPermission[permission] ?? [];
      list.push(route);
      byPermission[permission] = list;
    }
  }
  return byPermission;
}

export function buildRolesByPermission(
  roles: PermissionMatrixData["roles"],
): Record<string, string[]> {
  const byPermission: Record<string, string[]> = {};
  for (const role of roles) {
    for (const permission of role.permissions) {
      const list = byPermission[permission] ?? [];
      list.push(role.key);
      byPermission[permission] = list;
    }
  }
  return byPermission;
}

export function buildPermissionKinds(
  routesByPermission: Record<string, PermissionRouteEntry[]>,
): Record<string, { read: boolean; write: boolean }> {
  const kinds: Record<string, { read: boolean; write: boolean }> = {};
  for (const [permission, routes] of Object.entries(routesByPermission)) {
    kinds[permission] = {
      read: routes.some((route) => routeKind(route.method) === "read"),
      write: routes.some((route) => routeKind(route.method) === "write"),
    };
  }
  return kinds;
}

export function filterPermissions(
  permissions: readonly PermissionMeta[],
  options: {
    query: string;
    filter: PermissionFilter;
    routesByPermission: Record<string, PermissionRouteEntry[]>;
    kinds: Record<string, { read: boolean; write: boolean }>;
  },
): PermissionMeta[] {
  const needle = options.query.trim().toLowerCase();
  return permissions.filter((permission) => {
    if (options.filter === "sensitive" && !permission.requiresMfa) return false;
    if (options.filter === "read" && !options.kinds[permission.key]?.read) return false;
    if (options.filter === "write" && !options.kinds[permission.key]?.write) return false;
    if (!needle) return true;
    const haystacks = [
      permission.key,
      permission.description,
      permission.category,
      ...(options.routesByPermission[permission.key] ?? []).flatMap((route) => [
        route.method,
        route.url,
      ]),
    ];
    return haystacks.some((value) => value.toLowerCase().includes(needle));
  });
}

export const usePermissionMatrixController = () => {
  const { addToast } = useToasts();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matrix, setMatrix] = useState<PermissionMatrixData | null>(null);
  const [selectedRoleKey, setSelectedRoleKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PermissionFilter>("all");
  const [viewMode, setViewMode] = useState<PermissionViewMode>("matrix");
  const [routeQuery, setRouteQuery] = useState("");

  const selectedRole = useMemo(
    () => matrix?.roles.find((role) => role.key === selectedRoleKey) ?? null,
    [matrix, selectedRoleKey],
  );

  const diff: PermissionDiff = useMemo(() => {
    if (!selectedRole) return { added: [], removed: [] };
    return {
      added: draft.filter((key) => !selectedRole.permissions.includes(key)),
      removed: selectedRole.permissions.filter((key) => !draft.includes(key)),
    };
  }, [draft, selectedRole]);

  const hasChanges = diff.added.length > 0 || diff.removed.length > 0;

  const routesByPermission = useMemo(() => buildRoutesByPermission(matrix?.routes ?? []), [matrix]);
  const rolesByPermission = useMemo(() => buildRolesByPermission(matrix?.roles ?? []), [matrix]);
  const permissionKinds = useMemo(
    () => buildPermissionKinds(routesByPermission),
    [routesByPermission],
  );

  const visiblePermissions = useMemo(
    () =>
      filterPermissions(matrix?.permissions ?? [], {
        query,
        filter,
        routesByPermission,
        kinds: permissionKinds,
      }),
    [matrix, query, filter, routesByPermission, permissionKinds],
  );

  const groupedVisible = useMemo(() => {
    const byCategory = new Map<string, PermissionMeta[]>();
    for (const permission of visiblePermissions) {
      const list = byCategory.get(permission.category) ?? [];
      list.push(permission);
      byCategory.set(permission.category, list);
    }
    return [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [visiblePermissions]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, { active: number; total: number }> = {};
    for (const permission of matrix?.permissions ?? []) {
      const entry = counts[permission.category] ?? { active: 0, total: 0 };
      entry.total += 1;
      if (draft.includes(permission.key)) entry.active += 1;
      counts[permission.category] = entry;
    }
    return counts;
  }, [matrix, draft]);

  const routeRows: PermissionRouteRow[] = useMemo(() => {
    const rows = (matrix?.routes ?? []).map((route) => {
      const roles = new Set<string>();
      for (const permission of route.permissions) {
        for (const role of rolesByPermission[permission] ?? []) roles.add(role);
      }
      return {
        method: route.method,
        url: route.url,
        kind: routeKind(route.method),
        authenticated: route.authenticated,
        permissions: route.permissions,
        roles: [...roles],
        ...(route.note ? { note: route.note } : {}),
      };
    });
    return rows.sort((a, b) => a.url.localeCompare(b.url) || a.method.localeCompare(b.method));
  }, [matrix, rolesByPermission]);

  const visibleRoutes = useMemo(() => {
    const needle = routeQuery.trim().toLowerCase();
    if (!needle) return routeRows;
    return routeRows.filter((row) =>
      [row.method, row.url, ...row.permissions, ...row.roles].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
  }, [routeRows, routeQuery]);

  const detailFor = useCallback(
    (key: string): PermissionDiffDetail => ({
      key,
      description:
        matrix?.permissions.find((permission) => permission.key === key)?.description ?? key,
      routeCount: (routesByPermission[key] ?? []).length,
    }),
    [matrix, routesByPermission],
  );

  const diffDetails = useMemo(
    () => ({
      added: diff.added.map(detailFor),
      removed: diff.removed.map(detailFor),
    }),
    [diff, detailFor],
  );

  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await permissionMatrixService.getMatrix();
      setMatrix(data);
      setSelectedRoleKey((current) =>
        current && data.roles.some((role) => role.key === current)
          ? current
          : (data.roles[0]?.key ?? null),
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "No se pudo cargar la matriz de permisos.";
      setError(message);
      addToast(message, "error");
      logger.error("Error fetching permission matrix:", err);
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void fetchMatrix();
  }, [fetchMatrix]);

  useEffect(() => {
    if (selectedRole) setDraft([...selectedRole.permissions]);
  }, [selectedRoleKey, selectedRole]);

  const togglePermission = useCallback((key: string, checked: boolean) => {
    setDraft((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key),
    );
  }, []);

  const toggleCategory = useCallback(
    (category: string, enabled: boolean) => {
      const keys =
        matrix?.permissions
          .filter((permission) => permission.category === category)
          .map((permission) => permission.key) ?? [];
      setDraft((current) =>
        enabled
          ? [...new Set([...current, ...keys])]
          : current.filter((key) => !keys.includes(key)),
      );
    },
    [matrix],
  );

  const jumpToPermission = useCallback((key: string) => {
    setViewMode("matrix");
    setFilter("all");
    setQuery(key);
  }, []);

  const requestSave = useCallback(() => {
    if (hasChanges) setConfirming(true);
  }, [hasChanges]);

  const confirmSave = useCallback(async () => {
    if (!selectedRoleKey) return;
    setSaving(true);
    try {
      const result = await permissionMatrixService.updateRolePermissions(selectedRoleKey, draft);
      addToast(
        `Permisos de ${selectedRoleKey} actualizados (+${result.added.length} −${result.removed.length}).`,
        "success",
      );
      setConfirming(false);
      await fetchMatrix();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "No se pudo actualizar la matriz de permisos.";
      setError(message);
      addToast(message, "error");
      logger.error("Error updating permission matrix:", err);
    } finally {
      setSaving(false);
    }
  }, [addToast, draft, fetchMatrix, selectedRoleKey]);

  return {
    loading,
    saving,
    error,
    matrix,
    selectedRoleKey,
    setSelectedRoleKey,
    selectedRole,
    draft,
    diff,
    diffDetails,
    hasChanges,
    confirming,
    setConfirming,
    togglePermission,
    toggleCategory,
    requestSave,
    confirmSave,
    fetchMatrix,
    query,
    setQuery,
    filter,
    setFilter,
    viewMode,
    setViewMode,
    routeQuery,
    setRouteQuery,
    groupedVisible,
    categoryCounts,
    routesByPermission,
    rolesByPermission,
    permissionKinds,
    routeRows: visibleRoutes,
    totalRoutes: routeRows.length,
    jumpToPermission,
  };
};
