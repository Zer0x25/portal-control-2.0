import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "../../src/platform/fastify/permissions/catalog";
import {
  seedPermissionCatalog,
  type PermissionSeedClient,
} from "../../src/services/permissions/seedCatalog";

interface FakeRow {
  id: string;
  key?: string;
}

/** Cliente fake en memoria con la misma semántica upsert/createMany. */
function fakeClient(users: { id: string; role: string }[]) {
  const permissions = new Map<string, FakeRow & { key: string }>();
  const roles = new Map<string, FakeRow & { key: string }>();
  const links = new Set<string>();
  const assignments = new Set<string>();
  let revision: { id: number; revision: bigint } | undefined;
  let seq = 0;
  const nextId = () => `id-${++seq}`;

  const client = {
    permission: {
      upsert: async ({ where, create }: { where: { key: string }; create: { key: string } }) => {
        const found = permissions.get(where.key) ?? { id: nextId(), key: create.key };
        permissions.set(where.key, found);
        return found;
      },
    },
    role: {
      upsert: async ({ where, create }: { where: { key: string }; create: { key: string } }) => {
        const found = roles.get(where.key) ?? { id: nextId(), key: create.key };
        roles.set(where.key, found);
        return found;
      },
    },
    rolePermission: {
      upsert: async ({ create }: { create: { roleId: string; permissionId: string } }) => {
        links.add(`${create.roleId}|${create.permissionId}`);
        return create;
      },
    },
    userRoleAssignment: {
      createMany: async ({ data }: { data: { userId: string; roleId: string }[] }) => {
        let count = 0;
        for (const row of data) {
          const key = `${row.userId}|${row.roleId}`;
          if (!assignments.has(key)) {
            assignments.add(key);
            count += 1;
          }
        }
        return { count };
      },
    },
    user: { findMany: async () => users },
    permissionRevision: {
      upsert: async () => (revision ??= { id: 1, revision: 0n }),
    },
  } as unknown as PermissionSeedClient;

  return { client, permissions, roles, links, assignments, getRevision: () => revision };
}

describe("seed de catálogo RBAC (spec 124 AC4)", () => {
  const users = [
    { id: "u-admin", role: "Super_Administrador" },
    { id: "u-base", role: "Usuario" },
    { id: "u-arch", role: "Usuario", isArchived: true },
  ];

  it("siembra permisos, roles, vínculos y backfill; segunda pasada no duplica", async () => {
    const fake = fakeClient(users);

    const first = await seedPermissionCatalog(fake.client);
    expect(first.permissions).toBe(PERMISSIONS.length);
    expect(first.roles).toBe(6);
    expect(first.backfilledAssignments).toBe(2);

    const second = await seedPermissionCatalog(fake.client);
    expect(second.permissions).toBe(first.permissions);
    expect(second.roles).toBe(first.roles);
    expect(second.rolePermissions).toBe(first.rolePermissions);
    expect(second.backfilledAssignments).toBe(0);
    expect(fake.getRevision()).toEqual({ id: 1, revision: 0n });
  });

  it("la matriz sembrada refleja los defaults del catálogo", async () => {
    const fake = fakeClient(users);
    await seedPermissionCatalog(fake.client);

    const link = (roleKey: string, permissionKey: string) =>
      fake.links.has(`${fake.roles.get(roleKey)!.id}|${fake.permissions.get(permissionKey)!.id}`);

    expect(link("Super_Administrador", "permissions.manage")).toBe(true);
    expect(link("Usuario", "users.read")).toBe(false);
    expect(link("Usuario", "records.punch")).toBe(true);
    // kiosk.punch existe como permiso pero sin rol persistido.
    expect(fake.permissions.has("kiosk.punch")).toBe(true);
    expect([...fake.roles.keys()]).not.toContain("Kiosk_Employee");
  });

  it("usuarios archivados (isArchived) no reciben asignación (sin permisos en modo db)", async () => {
    const fake = fakeClient(users);
    await seedPermissionCatalog(fake.client);
    expect([...fake.assignments].some((a) => a.startsWith("u-arch|"))).toBe(false);
  });
});
