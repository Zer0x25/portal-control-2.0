import { isPermissionKey, type PermissionKey } from "./catalog";

/**
 * Índice de rutas del proceso (spec 125): cada entrada refleja el permiso
 * declarado por los guards `requirePermission`/`requireAnyPermission` al
 * registrar la ruta. Es memoria del proceso, reconstruida por cada
 * `buildFastifyApp`; nunca persiste en BD ni se mantiene a mano.
 */
export interface PermissionRouteEntry {
  method: string;
  url: string;
  /** `config.requiresAuth` de la ruta (distingue pública de solo-autenticada). */
  authenticated: boolean;
  /** Permisos exigidos por los guards etiquetados; `[]` si la ruta no exige ninguno. */
  permissions: PermissionKey[];
  /** Nota contextual (spec 126): regla adicional que decide el handler. */
  note?: string;
}

export const permissionRouteIndex: { routes: PermissionRouteEntry[] } = { routes: [] };

export function resetPermissionRouteIndex(): void {
  permissionRouteIndex.routes = [];
}

export function recordPermissionRoute(entry: PermissionRouteEntry): void {
  permissionRouteIndex.routes.push(entry);
}

/**
 * Lee los permisos etiquetados por los guards. Defensivo: cualquier hook que
 * no sea una función con `requiredPermissions` válido aporta `[]`.
 */
export function getHookPermissions(hook: unknown): PermissionKey[] {
  if (typeof hook !== "function") return [];
  const tagged = (hook as { requiredPermissions?: unknown }).requiredPermissions;
  if (!Array.isArray(tagged)) return [];
  return tagged.filter((value): value is PermissionKey => isPermissionKey(value));
}

/** Nota contextual adjunta por `conditionalPermission` (spec 126), si existe. */
export function getHookNote(hook: unknown): string | undefined {
  if (typeof hook !== "function") return undefined;
  const note = (hook as { permissionNote?: unknown }).permissionNote;
  return typeof note === "string" && note.length > 0 ? note : undefined;
}
