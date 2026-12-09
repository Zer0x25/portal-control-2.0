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

export type PermissionFilter = "all" | "read" | "write" | "sensitive" | "unused";
export type PermissionViewMode = "matrix" | "routes" | "simulate";
export type RouteKind = "read" | "write";

export type PermissionMeta = PermissionMatrixData["permissions"][number];

/** Días sin uso desde los que un permiso se marca para revisión (spec 128). */
export const STALE_USAGE_DAYS = 90;

const DAY_MS = 86_400_000;

/**
 * Etiqueta de «sin uso» para revisiones periódicas, o null si el permiso está
 * al día. Los de categoría `pages` nunca se marcan: gobiernan la UI y no
 * pasan por el guard de API (su uso no se registra).
 */
export function staleUsageLabel(permission: PermissionMeta, now: Date): string | null {
  if (permission.category === "pages") return null;
  // `?.`: un backend anterior a la spec 128 aún no envía `usage`.
  const lastUsedAt = permission.usage?.lastUsedAt;
  if (!lastUsedAt) return "Sin uso registrado";
  const days = Math.floor((now.getTime() - new Date(lastUsedAt).getTime()) / DAY_MS);
  return days > STALE_USAGE_DAYS ? `Sin uso hace ${days}d` : null;
}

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
    now?: Date;
  },
): PermissionMeta[] {
  const needle = options.query.trim().toLowerCase();
  return permissions.filter((permission) => {
    if (options.filter === "unused" && !staleUsageLabel(permission, options.now ?? new Date()))
      return false;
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

export interface AccessSimulation {
  pages: string[];
  readRoutes: PermissionRouteEntry[];
  writeRoutes: PermissionRouteEntry[];
  openRoutes: PermissionRouteEntry[];
}

/** Deriva el acceso efectivo de un conjunto de permisos (spec 127, AC1–AC2). */
export function buildAccessSimulation(
  routes: readonly PermissionRouteEntry[],
  granted: readonly string[],
): AccessSimulation {
  const grantedSet = new Set(granted);
  const readRoutes: PermissionRouteEntry[] = [];
  const writeRoutes: PermissionRouteEntry[] = [];
  const openRoutes: PermissionRouteEntry[] = [];
  for (const route of routes) {
    if (route.permissions.length === 0) {
      openRoutes.push(route);
    } else if (route.permissions.some((permission) => grantedSet.has(permission))) {
      (routeKind(route.method) === "read" ? readRoutes : writeRoutes).push(route);
    }
  }
  const byUrl = (a: PermissionRouteEntry, b: PermissionRouteEntry) =>
    a.url.localeCompare(b.url) || a.method.localeCompare(b.method);
  return {
    pages: granted.filter((permission) => permission.startsWith("pages.")),
    readRoutes: readRoutes.sort(byUrl),
    writeRoutes: writeRoutes.sort(byUrl),
    openRoutes: openRoutes.sort(byUrl),
  };
}

export interface SodWarning {
  id: string;
  level: "warning" | "danger";
  message: string;
}

const ADMIN_ROLES = new Set(["Super_Administrador", "Administrador"]);

/** Alertas de separación de funciones sobre un borrador (spec 127, AC3–AC4). */
export function buildSeparationOfDutiesWarnings(
  roleKey: string | null,
  draft: readonly string[],
  permissions: readonly PermissionMeta[],
): SodWarning[] {
  if (!roleKey) return [];
  const granted = new Set(draft);
  const warnings: SodWarning[] = [];
  const isAdmin = ADMIN_ROLES.has(roleKey);

  if (granted.has("permissions.manage") && !isAdmin) {
    warnings.push({
      id: "manage-outside-admin",
      level: "danger",
      message: `«${roleKey}» podrá modificar la matriz de permisos: se auto-gobierna y puede darse cualquier otro permiso.`,
    });
  } else if (!isAdmin) {
    const sensitive = permissions.filter(
      (permission) => permission.requiresMfa && granted.has(permission.key),
    );
    if (sensitive.length > 0) {
      warnings.push({
        id: "sensitive-outside-admin",
        level: "warning",
        message: `«${roleKey}» recibirá permisos sensibles (${sensitive.map((p) => p.key).join(", ")}), habituales solo en administradores.`,
      });
    }
  }

  if (
    (granted.has("users.write") || granted.has("permissions.manage")) &&
    !granted.has("audit.read")
  ) {
    warnings.push({
      id: "audit-blind-spot",
      level: "warning",
      message: `«${roleKey}» podrá cambiar usuarios/permisos sin ver la auditoría en la UI (falta «audit.read»): sus cambios quedarán registrados, pero ciegos para ese rol.`,
    });
  }

  if (roleKey === "Fiscalizador" && !granted.has("audit.read")) {
    warnings.push({
      id: "fiscalizador-blind",
      level: "warning",
      message:
        "El rol Fiscalizador pierde «audit.read», su función de fiscalización: revisará sin evidencia.",
    });
  }

  if (!draft.some((permission) => permission.startsWith("pages."))) {
    warnings.push({
      id: "no-pages",
      level: "warning",
      message: `«${roleKey}» quedará sin ninguna página (pages.*): el aterrizaje dependerá del fallback por rol.`,
    });
  }

  if (granted.has("records.export") && !granted.has("records.read")) {
    warnings.push({
      id: "export-without-read",
      level: "warning",
      message: `«${roleKey}» podrá exportar registros sin poder listarlos en pantalla («records.export» sin «records.read»).`,
    });
  }

  return warnings;
}

const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** CSV de la matriz guardada para auditores externos (spec 127, AC5). */
export function buildMatrixCsv(
  matrix: PermissionMatrixData,
  routesByPermission: Record<string, PermissionRouteEntry[]>,
): string {
  const header = [
    "permission",
    "description",
    "category",
    "requires_mfa",
    "read_routes",
    "write_routes",
    "last_used_at",
    "use_count",
    ...matrix.roles.map((role) => role.key),
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const permission of matrix.permissions) {
    const routes = routesByPermission[permission.key] ?? [];
    const readCount = routes.filter((route) => routeKind(route.method) === "read").length;
    const writeCount = routes.length - readCount;
    lines.push(
      [
        permission.key,
        permission.description,
        permission.category,
        permission.requiresMfa ? 1 : 0,
        readCount,
        writeCount,
        permission.usage?.lastUsedAt ?? "",
        permission.usage?.useCount ?? 0,
        ...matrix.roles.map((role) => (role.permissions.includes(permission.key) ? 1 : 0)),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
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
  const [simulatorRoleKey, setSimulatorRoleKey] = useState<string | null>(null);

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

  const usageNow = useMemo(() => new Date(), []);

  const usageStaleLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const permission of matrix?.permissions ?? []) {
      const label = staleUsageLabel(permission, usageNow);
      if (label) labels[permission.key] = label;
    }
    return labels;
  }, [matrix, usageNow]);

  const visiblePermissions = useMemo(
    () =>
      filterPermissions(matrix?.permissions ?? [], {
        query,
        filter,
        routesByPermission,
        kinds: permissionKinds,
        now: usageNow,
      }),
    [matrix, query, filter, routesByPermission, permissionKinds, usageNow],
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

  const effectiveSimulatorRoleKey = useMemo(() => {
    if (
      simulatorRoleKey &&
      (matrix?.roles.some((role) => role.key === simulatorRoleKey) ?? false)
    ) {
      return simulatorRoleKey;
    }
    return selectedRoleKey;
  }, [matrix, selectedRoleKey, simulatorRoleKey]);

  const simulatorRole = useMemo(
    () => matrix?.roles.find((role) => role.key === effectiveSimulatorRoleKey) ?? null,
    [matrix, effectiveSimulatorRoleKey],
  );

  const simulatorUsesDraft =
    effectiveSimulatorRoleKey !== null && effectiveSimulatorRoleKey === selectedRoleKey;

  const simulatorPermissions = useMemo(() => {
    if (!simulatorRole) return [];
    return simulatorUsesDraft ? draft : simulatorRole.permissions;
  }, [draft, simulatorRole, simulatorUsesDraft]);

  const simulation = useMemo(
    () => buildAccessSimulation(matrix?.routes ?? [], simulatorPermissions),
    [matrix, simulatorPermissions],
  );

  const simulatorGrouped = useMemo(() => {
    const byCategory = new Map<string, PermissionMeta[]>();
    for (const permission of matrix?.permissions ?? []) {
      if (!simulatorPermissions.includes(permission.key)) continue;
      const list = byCategory.get(permission.category) ?? [];
      list.push(permission);
      byCategory.set(permission.category, list);
    }
    return [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [matrix, simulatorPermissions]);

  const sodWarnings = useMemo(
    () => buildSeparationOfDutiesWarnings(selectedRoleKey, draft, matrix?.permissions ?? []),
    [selectedRoleKey, draft, matrix],
  );

  const exportMatrixCsv = useCallback(() => {
    if (!matrix) return;
    const csv = buildMatrixCsv(matrix, routesByPermission);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "matriz-permisos.csv";
    link.click();
    URL.revokeObjectURL(url);
  }, [matrix, routesByPermission]);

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
    simulatorRoleKey: effectiveSimulatorRoleKey,
    setSimulatorRoleKey,
    simulatorUsesDraft,
    simulatorPermissions,
    simulation,
    simulatorGrouped,
    sodWarnings,
    exportMatrixCsv,
    usageStaleLabels,
  };
};
