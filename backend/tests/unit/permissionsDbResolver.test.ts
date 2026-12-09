import { describe, expect, it, vi } from "vitest";
import {
  createDbPermissionResolver,
  type DbPermissionLoader,
} from "../../src/services/permissions/dbResolver";

function fakeLoader() {
  const state = {
    revision: "1",
    byRole: new Map<string, readonly string[]>([
      ["Usuario", ["records.read", "records.punch"]],
      ["Supervisor", ["records.read", "corrections.resolve"]],
    ]),
    assignments: new Map<string, readonly string[]>([["u1", ["Usuario"]]]),
    fail: false,
  };
  const loader: DbPermissionLoader = {
    loadRevision: async () => {
      if (state.fail) throw new Error("db caída");
      return state.revision;
    },
    loadRolePermissions: async () => state.byRole,
    loadUserRoleKeys: async (userId) => state.assignments.get(userId) ?? [],
  };
  return { state, loader };
}

describe("DbPermissionResolver (spec 124 AC5)", () => {
  it("resuelve la unión de permisos de los roles asignados en BD", async () => {
    const { loader } = fakeLoader();
    const resolver = createDbPermissionResolver(loader);
    await expect(resolver.resolve({ id: "u1", role: "Super_Administrador" })).resolves.toEqual([
      "records.read",
      "records.punch",
    ]);
  });

  it("un cambio de matriz se refleja al subir la revisión, sin re-login", async () => {
    const { state, loader } = fakeLoader();
    const resolver = createDbPermissionResolver(loader);
    await expect(resolver.resolve({ id: "u1", role: "Usuario" })).resolves.toContain(
      "records.punch",
    );

    state.byRole = new Map([["Usuario", ["records.read"]]]);
    state.revision = "2";
    await expect(resolver.resolve({ id: "u1", role: "Usuario" })).resolves.toEqual([
      "records.read",
    ]);
  });

  it("sin asignaciones cae a los defaults del catálogo por rol (fail-safe)", async () => {
    const { loader } = fakeLoader();
    const resolver = createDbPermissionResolver(loader);
    const owned = await resolver.resolve({ id: "sin-rol", role: "Super_Administrador" });
    expect(owned).toContain("admin.restore");
  });

  it("BD vacía (sin roles) cae a defaults, nunca a todo denegado", async () => {
    const { state, loader } = fakeLoader();
    state.byRole = new Map();
    const resolver = createDbPermissionResolver(loader);
    await expect(resolver.resolve({ id: "u1", role: "Usuario" })).resolves.toContain(
      "records.punch",
    );
  });

  it("error de BD: fallback a catálogo y error reportado una vez por resolve", async () => {
    const { state, loader } = fakeLoader();
    state.fail = true;
    const onError = vi.fn();
    const resolver = createDbPermissionResolver(loader, onError);
    await expect(resolver.resolve({ id: "u1", role: "Usuario" })).resolves.toContain(
      "records.read",
    );
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
