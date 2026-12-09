import type { User, UserRole } from "../types/user";

/**
 * Permisos efectivos en el cliente (spec 124, AC7).
 *
 * La fuente es `currentUser.permissions` (resuelto por el backend en login).
 * El fallback por rol cubre sesiones emitidas antes del despliegue y espeja
 * los defaults del catálogo backend (`backend/src/platform/fastify/
 * permissions/catalog.ts`) solo para los permisos que consume la UI; el
 * backend sigue siendo la única frontera real de autorización.
 */
const ROLE_FALLBACK: Partial<Record<UserRole, readonly string[]>> = {
  Super_Administrador: [
    "records.read",
    "records.indicators",
    "notes.read",
    "meters.read",
    "audit.read",
    "email.read",
    "configs.readSensitive",
    "users.read",
    "employees.write",
    "shifts.read",
    "shifts.write",
    "admin.read",
    "permissions.read",
    "permissions.manage",
    "pages.dashboard",
    "pages.supervisor",
    "pages.communications",
    "pages.workerPortal",
  ],
  Administrador: [
    "records.read",
    "records.indicators",
    "notes.read",
    "meters.read",
    "audit.read",
    "email.read",
    "configs.readSensitive",
    "users.read",
    "employees.write",
    "shifts.read",
    "shifts.write",
    "pages.dashboard",
    "pages.supervisor",
    "pages.communications",
  ],
  Supervisor: [
    "records.read",
    "records.indicators",
    "notes.read",
    "shifts.read",
    "shifts.write",
    "employees.write",
    "pages.supervisor",
    "pages.communications",
  ],
  Reloj_Control: [
    "records.read",
    "records.indicators",
    "notes.read",
    "meters.read",
    "employees.write",
    "shifts.read",
    "pages.dashboard",
    "pages.communications",
  ],
  Fiscalizador: [
    "records.read",
    "records.indicators",
    "audit.read",
    "shifts.read",
    "pages.communications",
  ],
  Usuario: ["records.read", "shifts.read", "pages.workerPortal"],
};

type PermissionSubject = Pick<User, "role" | "permissions"> | null | undefined;

export function effectivePermissions(user: PermissionSubject): readonly string[] {
  if (!user) return [];
  return user.permissions ?? ROLE_FALLBACK[user.role] ?? [];
}

export function hasPermission(user: PermissionSubject, permission: string): boolean {
  return effectivePermissions(user).includes(permission);
}

export function hasAnyPermission(user: PermissionSubject, permissions: readonly string[]): boolean {
  const owned = effectivePermissions(user);
  return permissions.some((permission) => owned.includes(permission));
}
