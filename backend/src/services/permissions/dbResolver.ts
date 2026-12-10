import prisma from "../db";
import { logger } from "../../utils/logger";
import { permissionsForRole, type PermissionKey } from "../../platform/fastify/permissions/catalog";
import type {
  PermissionResolver,
  PermissionSubject,
} from "../../platform/fastify/permissions/resolver";

/**
 * Resolver de permisos desde BD (spec 124, AC5). La matriz rol→permisos se
 * cachea por `PermissionRevision`: cada cambio en runtime sube la revisión y
 * la próxima request ya resuelve con la matriz nueva, sin re-login.
 *
 * Fail-safe: BD vacía o error de lectura ⇒ defaults del catálogo en código
 * (nunca deniega todo ni concede todo) y el error queda registrado.
 */
export interface DbPermissionLoader {
  loadRevision(): Promise<string>;
  loadRolePermissions(): Promise<ReadonlyMap<string, readonly string[]>>;
  loadUserRoleKeys(userId: string): Promise<readonly string[]>;
}

export const prismaPermissionLoader: DbPermissionLoader = {
  async loadRevision() {
    const row = await prisma.permissionRevision.findUnique({ where: { id: 1 } });
    return row ? row.revision.toString() : "0";
  },
  async loadRolePermissions() {
    const roles = await prisma.role.findMany({
      select: {
        key: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
    });
    return new Map(
      roles.map((role) => [role.key, role.permissions.map(({ permission }) => permission.key)]),
    );
  },
  async loadUserRoleKeys(userId) {
    const rows = await prisma.userRoleAssignment.findMany({
      where: { userId },
      select: { role: { select: { key: true } } },
    });
    return rows.map(({ role }) => role.key);
  },
};

export function createDbPermissionResolver(
  loader: DbPermissionLoader = prismaPermissionLoader,
  onError?: (error: unknown) => void,
): PermissionResolver {
  let cached: { revision: string; byRole: ReadonlyMap<string, readonly string[]> } | undefined;
  const byUser = new Map<string, readonly PermissionKey[]>();

  const fallback = (subject: PermissionSubject) => permissionsForRole(subject.role);

  return {
    source: "db",
    async resolve(subject) {
      if (subject.isArchived) return [];
      try {
        const revision = await loader.loadRevision();
        if (!cached || cached.revision !== revision) {
          cached = { revision, byRole: await loader.loadRolePermissions() };
          byUser.clear();
        }
        if (cached.byRole.size === 0) return fallback(subject);

        const cacheKey = subject.id ?? "";
        const hit = byUser.get(cacheKey);
        if (hit) return hit;

        const roleKeys = subject.id ? await loader.loadUserRoleKeys(subject.id) : [];
        if (roleKeys.length === 0) return fallback(subject);

        const owned = new Set<PermissionKey>();
        for (const roleKey of roleKeys) {
          for (const permission of cached.byRole.get(roleKey) ?? []) {
            owned.add(permission as PermissionKey);
          }
        }
        const result = [...owned];
        if (cacheKey) byUser.set(cacheKey, result);
        return result;
      } catch (error) {
        (onError ?? ((err) => logger.error("PERMISSIONS_SOURCE=db falló; usando catálogo", err)))(
          error,
        );
        return fallback(subject);
      }
    },
  };
}
