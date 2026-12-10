import type { PrismaClient } from "../../generated/prisma/client";
import { ASSIGNABLE_ROLES, PERMISSIONS } from "../../platform/fastify/permissions/catalog";

/**
 * Siembra idempotente del catálogo RBAC (spec 124, AC4): permisos, roles
 * legacy, vínculo rol↔permiso con los defaults del código, singleton de
 * revisión y backfill usuario→rol desde `User.role`.
 *
 * Solo inserta/actualiza el catálogo; nunca borra asignaciones existentes,
 * para no revertir la matriz editada en runtime al re-sembrar.
 */
export type PermissionSeedClient = Pick<
  PrismaClient,
  "permission" | "role" | "rolePermission" | "userRoleAssignment" | "user" | "permissionRevision"
>;

export interface PermissionSeedResult {
  permissions: number;
  roles: number;
  rolePermissions: number;
  backfilledAssignments: number;
}

export async function seedPermissionCatalog(
  client: PermissionSeedClient,
): Promise<PermissionSeedResult> {
  const permissionIds = new Map<string, string>();
  for (const permission of PERMISSIONS) {
    const row = await client.permission.upsert({
      where: { key: permission.key },
      create: {
        key: permission.key,
        description: permission.description,
        category: permission.category,
        requiresMfa: permission.requiresMfa ?? false,
      },
      update: {
        description: permission.description,
        category: permission.category,
        requiresMfa: permission.requiresMfa ?? false,
      },
    });
    permissionIds.set(permission.key, row.id);
  }

  const roleIds = new Map<string, string>();
  for (const roleKey of ASSIGNABLE_ROLES) {
    const row = await client.role.upsert({
      where: { key: roleKey },
      create: { key: roleKey, name: roleKey, isSystem: true },
      update: { name: roleKey, isSystem: true },
    });
    roleIds.set(roleKey, row.id);
  }

  let rolePermissions = 0;
  for (const permission of PERMISSIONS) {
    const permissionId = permissionIds.get(permission.key)!;
    for (const roleKey of permission.roles) {
      const roleId = roleIds.get(roleKey);
      if (!roleId) continue; // p. ej. kiosk.punch: rol no persistido
      await client.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        create: { roleId, permissionId },
        update: {},
      });
      rolePermissions += 1;
    }
  }

  await client.permissionRevision.upsert({
    where: { id: 1 },
    create: { id: 1, revision: 0 },
    update: {},
  });

  const assignable = new Set<string>(ASSIGNABLE_ROLES);
  const allUsers = await client.user.findMany({
    select: { id: true, role: true, isArchived: true },
  });
  // Spec 131: las cuentas archivadas no reciben asignación (sin permisos).
  const users = allUsers.filter((user) => assignable.has(user.role) && !user.isArchived);
  const assignments = users
    .map((user) => ({ userId: user.id, roleId: roleIds.get(user.role)! }))
    .filter((row) => row.roleId !== undefined);
  const backfill = assignments.length
    ? await client.userRoleAssignment.createMany({ data: assignments, skipDuplicates: true })
    : { count: 0 };

  return {
    permissions: permissionIds.size,
    roles: roleIds.size,
    rolePermissions,
    backfilledAssignments: backfill.count,
  };
}
