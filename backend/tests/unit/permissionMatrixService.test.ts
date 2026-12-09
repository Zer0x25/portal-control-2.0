import { describe, expect, it, vi } from "vitest";
import {
  createPermissionMatrixService,
  type PermissionMatrixDeps,
} from "../../src/services/permissions/permissionMatrixService";

interface FakeState {
  permissions: Map<string, { id: string; key: string }>;
  roles: Map<string, { id: string; key: string; name: string }>;
  links: Set<string>;
  assignments: { userId: string; roleKey: string }[];
  revision: bigint;
}

function fakeState(): FakeState {
  const permissions = new Map<string, { id: string; key: string }>();
  const add = (key: string) => permissions.set(key, { id: `p-${key}`, key });
  ["records.read", "records.punch", "users.read", "permissions.manage"].forEach(add);
  const roles = new Map([
    [
      "Super_Administrador",
      { id: "r-sa", key: "Super_Administrador", name: "Super_Administrador" },
    ],
    ["Usuario", { id: "r-us", key: "Usuario", name: "Usuario" }],
  ]);
  const links = new Set([
    "r-sa|p-records.read",
    "r-sa|p-permissions.manage",
    "r-us|p-records.read",
    "r-us|p-records.punch",
  ]);
  return {
    permissions,
    roles,
    links,
    assignments: [{ userId: "admin-1", roleKey: "Super_Administrador" }],
    revision: 0n,
  };
}

function fakeDeps(state: FakeState) {
  const client = {
    permission: {
      findMany: async () =>
        [...state.permissions.values()].map(({ key }) => ({
          key,
          description: key,
          category: "records",
          requiresMfa: false,
        })),
    },
    role: {
      findMany: async () =>
        [...state.roles.values()].map((role) => ({
          key: role.key,
          name: role.name,
          permissions: [...state.links]
            .filter((link) => link.startsWith(`${role.id}|`))
            .map((link) => ({
              permission: {
                key: state.permissions.get(link.split("|")[1].slice(2))!.key,
              },
            })),
        })),
      findUnique: async ({ where }: { where: { key: string } }) => {
        const role = state.roles.get(where.key);
        if (!role) return null;
        return {
          id: role.id,
          permissions: [...state.links]
            .filter((link) => link.startsWith(`${role.id}|`))
            .map((link) => ({
              permission: {
                key: state.permissions.get(link.split("|")[1].slice(2))!.key,
              },
            })),
        };
      },
    },
    permissionRevision: {
      upsert: async () => {
        state.revision += 1n;
        return { id: 1, revision: state.revision };
      },
    },
  };

  const tx = {
    ...client,
    permission: {
      findMany: async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in.map((key) => state.permissions.get(key)!).filter(Boolean),
    },
    role: client.role,
    userRoleAssignment: {
      findMany: async () =>
        state.assignments.map(({ userId, roleKey }) => ({
          userId,
          role: { key: roleKey },
        })),
    },
    rolePermission: {
      deleteMany: async ({
        where,
      }: {
        where: { roleId: string; permissionId: { in: string[] } };
      }) => {
        for (const permissionId of where.permissionId.in) {
          state.links.delete(`${where.roleId}|${permissionId}`);
        }
        return { count: where.permissionId.in.length };
      },
      createMany: async ({ data }: { data: { roleId: string; permissionId: string }[] }) => {
        let count = 0;
        for (const row of data) {
          const key = `${row.roleId}|${row.permissionId}`;
          if (!state.links.has(key)) {
            state.links.add(key);
            count += 1;
          }
        }
        return { count };
      },
    },
    permissionRevision: client.permissionRevision,
  };

  const audit = vi.fn(async () => undefined);
  const deps = {
    client: client as unknown as PermissionMatrixDeps["client"],
    withTransaction: async (fn: never) => (fn as (t: unknown) => Promise<unknown>)(tx),
    audit,
  } as unknown as PermissionMatrixDeps;

  return { deps, audit, tx };
}

describe("permissionMatrixService (spec 124 AC6)", () => {
  it("getMatrix refleja la BD sembrada", async () => {
    const { deps } = fakeDeps(fakeState());
    const service = createPermissionMatrixService(deps);
    const matrix = await service.getMatrix();
    expect(matrix.source).toBe("db");
    expect(matrix.roles.find((r) => r.key === "Usuario")?.permissions).toContain("records.punch");
  });

  it("getMatrix incluye routes del índice inyectado (spec 125 AC3)", async () => {
    const { deps } = fakeDeps(fakeState());
    const routes = [
      { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
      { method: "GET", url: "/api/health", authenticated: false, permissions: [] },
    ] as unknown as ReturnType<NonNullable<PermissionMatrixDeps["routeIndex"]>>;
    deps.routeIndex = () => routes;
    const service = createPermissionMatrixService(deps);
    const matrix = await service.getMatrix();
    expect(matrix.routes).toEqual(routes);
  });

  it("getMatrix sin índice inyectado devuelve routes vacío", async () => {
    const { deps } = fakeDeps(fakeState());
    const service = createPermissionMatrixService(deps);
    const matrix = await service.getMatrix();
    expect(matrix.routes).toEqual([]);
  });

  it("getMatrix con BD vacía cae al catálogo en código", async () => {
    const state = fakeState();
    state.permissions.clear();
    state.roles.clear();
    const { deps } = fakeDeps(state);
    const service = createPermissionMatrixService(deps);
    const matrix = await service.getMatrix();
    expect(matrix.source).toBe("code");
    expect(matrix.roles.find((r) => r.key === "Super_Administrador")?.permissions).toContain(
      "permissions.manage",
    );
  });

  it("actualiza con diff, sube la revisión y audita antes/después", async () => {
    const state = fakeState();
    const { deps, audit } = fakeDeps(state);
    const service = createPermissionMatrixService(deps);

    const result = await service.updateRolePermissions(
      "Usuario",
      ["records.read", "users.read"],
      "admin-1",
    );

    expect(result.added).toEqual(["users.read"]);
    expect(result.removed).toEqual(["records.punch"]);
    expect(state.revision).toBe(1n);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUsername: "admin-1",
        action: "PERMISSION_MATRIX_UPDATED",
        details: expect.objectContaining({ added: ["users.read"], removed: ["records.punch"] }),
      }),
    );
  });

  it("rechaza permisos fuera del catálogo sin tocar la matriz", async () => {
    const state = fakeState();
    const { deps, audit } = fakeDeps(state);
    const service = createPermissionMatrixService(deps);
    await expect(
      service.updateRolePermissions("Usuario", ["records.read", "no.existe"], "admin-1"),
    ).rejects.toThrow(/fuera del catálogo/);
    expect(audit).not.toHaveBeenCalled();
    expect(state.revision).toBe(0n);
  });

  it("Super_Administrador no puede perder permissions.manage", async () => {
    const { deps } = fakeDeps(fakeState());
    const service = createPermissionMatrixService(deps);
    await expect(
      service.updateRolePermissions("Super_Administrador", ["records.read"], "admin-1"),
    ).rejects.toThrow(/permissions\.manage/);
  });

  it("rechaza dejar la instalación sin ningún administrador de matriz", async () => {
    const state = fakeState();
    // El único holder vive en Usuario para este escenario.
    state.assignments = [{ userId: "u-base", roleKey: "Usuario" }];
    state.links.add("r-us|p-permissions.manage");
    const { deps } = fakeDeps(state);
    const service = createPermissionMatrixService(deps);
    await expect(
      service.updateRolePermissions("Usuario", ["records.read"], "admin-1"),
    ).rejects.toThrow(/sin ningún usuario con permissions\.manage/);
  });

  it("rol inexistente responde NotFound", async () => {
    const { deps } = fakeDeps(fakeState());
    const service = createPermissionMatrixService(deps);
    await expect(
      service.updateRolePermissions("RolFantasma", ["records.read"], "admin-1"),
    ).rejects.toThrow(/Rol no encontrado/);
  });
});
