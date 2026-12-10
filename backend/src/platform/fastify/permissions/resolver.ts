import { permissionsForRole, type PermissionKey } from "./catalog";

/**
 * Resolución de permisos efectivos (spec 124, ADR-0036).
 *
 * La interfaz es la única dependencia de `buildFastifyApp` y de los guards:
 * la Fase 1 usa la fuente `code` (catálogo); la Fase 3 inyecta la impl. `db`
 * (asignaciones editables) sin tocar consumidores.
 */
export interface PermissionSubject {
  id?: string;
  role: string;
  permissions?: readonly string[];
  /** Spec 131: cuenta archivada ⇒ sin permisos efectivos, cualquiera sea el rol. */
  isArchived?: boolean;
}

export interface PermissionResolver {
  readonly source: "code" | "db";
  resolve(subject: PermissionSubject): Promise<readonly PermissionKey[]>;
}

/** Fuente `code`: defaults del catálogo según rol legacy del usuario. */
export const codePermissionResolver: PermissionResolver = {
  source: "code",
  async resolve(subject) {
    if (subject.isArchived) return [];
    return permissionsForRole(subject.role);
  },
};

/**
 * Permisos efectivos de un sujeto ya autenticado.
 * Si el resolver de la app ya decoró `permissions`, manda ese conjunto
 * (en modo `db` refleja la matriz vigente); si no, se deriva del catálogo
 * por rol (equivalente a la matriz histórica).
 */
export function effectivePermissions(subject: PermissionSubject): readonly string[] {
  if (subject.isArchived) return [];
  return subject.permissions ?? permissionsForRole(subject.role);
}

export function subjectHasPermission(subject: PermissionSubject, permission: string): boolean {
  return effectivePermissions(subject).includes(permission);
}

export function subjectHasAnyPermission(
  subject: PermissionSubject,
  permissions: readonly string[],
): boolean {
  const owned = effectivePermissions(subject);
  return permissions.some((permission) => owned.includes(permission));
}
