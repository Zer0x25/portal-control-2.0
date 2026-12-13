import type { Prisma } from "../../generated/prisma/client";
import type { AuditCategory } from "../../utils/auditCategories";
import type prisma from "../db";
import { NotFoundError, ValidationError } from "../../utils/AppError";
import {
  ASSIGNABLE_ROLES,
  PERMISSIONS,
  isPermissionKey,
  permissionsForRole,
} from "../../platform/fastify/permissions/catalog";
import type { PermissionRouteEntry } from "../../platform/fastify/permissions/routeIndex";

export interface PermissionMatrixAuditEntry {
  actorUsername: string;
  action: string;
  category: AuditCategory;
  severity: string;
  details: Record<string, unknown>;
}

export interface PermissionUsageView {
  lastUsedAt: string | null;
  useCount: number;
}

export interface PermissionMatrixDeps {
  client: Pick<
    typeof prisma,
    | "permission"
    | "role"
    | "rolePermission"
    | "userRoleAssignment"
    | "permissionRevision"
    | "permissionUsage"
  >;
  withTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
  audit(entry: PermissionMatrixAuditEntry): Promise<void>;
  /** Índice de rutas del proceso (spec 125); ausente en tests puros de servicio. */
  routeIndex?: () => PermissionRouteEntry[];
}

export interface PermissionMatrixView {
  source: "db" | "code";
  permissions: {
    key: string;
    description: string;
    category: string;
    requiresMfa: boolean;
    /** Uso efectivo registrado en el guard (spec 128, ADR-0037). */
    usage: PermissionUsageView;
  }[];
  roles: { key: string; name: string; permissions: string[] }[];
  /** Rutas registradas con el permiso que exige cada una (spec 125, AC3). */
  routes: PermissionRouteEntry[];
}

export interface RolePermissionsUpdate {
  roleKey: string;
  permissions: string[];
  added: string[];
  removed: string[];
}

const MANAGE_PERMISSION = "permissions.manage";
const SUPER_ADMIN_ROLE = "Super_Administrador";

const EMPTY_USAGE: PermissionUsageView = { lastUsedAt: null, useCount: 0 };

/** Matriz derivada del catálogo en código (BD vacía): fail-safe de la spec 124. */
function catalogMatrix(usageByKey: Map<string, PermissionUsageView>): PermissionMatrixView {
  return {
    source: "code",
    permissions: PERMISSIONS.map((p) => ({
      key: p.key,
      description: p.description,
      category: p.category,
      requiresMfa: p.requiresMfa ?? false,
      usage: usageByKey.get(p.key) ?? EMPTY_USAGE,
    })),
    roles: ASSIGNABLE_ROLES.map((key) => ({
      key,
      name: key,
      permissions: [...permissionsForRole(key)],
    })),
    routes: [],
  };
}

export function createPermissionMatrixService(deps: PermissionMatrixDeps) {
  return {
    async getMatrix(): Promise<PermissionMatrixView> {
      const [permissions, roles, usageRows] = await Promise.all([
        deps.client.permission.findMany({
          orderBy: { key: "asc" },
          select: { key: true, description: true, category: true, requiresMfa: true },
        }),
        deps.client.role.findMany({
          orderBy: { key: "asc" },
          select: {
            key: true,
            name: true,
            permissions: { select: { permission: { select: { key: true } } } },
          },
        }),
        // Batch único: la tabla tiene a lo sumo una fila por clave del catálogo.
        deps.client.permissionUsage?.findMany({
          select: { permissionKey: true, lastUsedAt: true, useCount: true },
        }) ?? Promise.resolve([]),
      ]);
      const usageByKey = new Map<string, PermissionUsageView>(
        usageRows.map((row) => [
          row.permissionKey,
          { lastUsedAt: row.lastUsedAt.toISOString(), useCount: row.useCount },
        ]),
      );
      const routes = deps.routeIndex?.() ?? [];
      if (permissions.length === 0 || roles.length === 0)
        return { ...catalogMatrix(usageByKey), routes };
      return {
        source: "db",
        permissions: permissions.map((permission) => ({
          ...permission,
          usage: usageByKey.get(permission.key) ?? EMPTY_USAGE,
        })),
        roles: roles.map((role) => ({
          key: role.key,
          name: role.name,
          permissions: role.permissions.map(({ permission }) => permission.key),
        })),
        routes,
      };
    },

    async updateRolePermissions(
      roleKey: string,
      nextPermissions: string[],
      actorUsername: string,
    ): Promise<RolePermissionsUpdate> {
      const next = [...new Set(nextPermissions)];
      const unknown = next.filter((key) => !isPermissionKey(key));
      if (unknown.length > 0) {
        throw new ValidationError(`Permisos fuera del catálogo: ${unknown.join(", ")}`);
      }

      const result = await deps.withTransaction(async (tx) => {
        const role = await tx.role.findUnique({
          where: { key: roleKey },
          select: {
            id: true,
            permissions: { select: { permission: { select: { key: true } } } },
          },
        });
        if (!role) throw new NotFoundError(`Rol no encontrado: ${roleKey}`);

        if (roleKey === SUPER_ADMIN_ROLE && !next.includes(MANAGE_PERMISSION)) {
          throw new ValidationError(
            "El rol Super_Administrador no puede perder permissions.manage (protección del último administrador).",
          );
        }

        // Guarda global: tras el cambio debe quedar al menos un usuario con
        // permissions.manage efectivo (vía cualquier rol asignado).
        const [allRoles, assignments] = await Promise.all([
          tx.role.findMany({
            select: {
              key: true,
              permissions: { select: { permission: { select: { key: true } } } },
            },
          }),
          tx.userRoleAssignment.findMany({
            select: { userId: true, role: { select: { key: true } } },
          }),
        ]);
        const managingRoles = new Set(
          allRoles
            .filter((candidate) =>
              (candidate.key === roleKey
                ? next
                : candidate.permissions.map(({ permission }) => permission.key)
              ).includes(MANAGE_PERMISSION),
            )
            .map((candidate) => candidate.key),
        );
        const holders = new Set(
          assignments
            .filter(({ role: assigned }) => managingRoles.has(assigned.key))
            .map(({ userId }) => userId),
        );
        if (holders.size === 0) {
          throw new ValidationError(
            "El cambio dejaría la instalación sin ningún usuario con permissions.manage.",
          );
        }

        const before = role.permissions.map(({ permission }) => permission.key);
        const added = next.filter((key) => !before.includes(key));
        const removed = before.filter((key) => !next.includes(key));

        if (removed.length > 0) {
          const removedIds = await tx.permission.findMany({
            where: { key: { in: removed } },
            select: { id: true },
          });
          await tx.rolePermission.deleteMany({
            where: { roleId: role.id, permissionId: { in: removedIds.map((p) => p.id) } },
          });
        }
        if (added.length > 0) {
          const addedIds = await tx.permission.findMany({
            where: { key: { in: added } },
            select: { id: true },
          });
          await tx.rolePermission.createMany({
            data: addedIds.map((permission) => ({ roleId: role.id, permissionId: permission.id })),
            skipDuplicates: true,
          });
        }

        await tx.permissionRevision.upsert({
          where: { id: 1 },
          create: { id: 1, revision: 1 },
          update: { revision: { increment: 1 } },
        });

        return { roleKey, permissions: next, added, removed };
      });

      await deps.audit({
        actorUsername,
        action: "PERMISSION_MATRIX_UPDATED",
        category: "AUTH",
        severity: "CRITICAL",
        details: {
          roleKey: result.roleKey,
          added: result.added,
          removed: result.removed,
          permissions: result.permissions,
        },
      });

      return result;
    },
  };
}
