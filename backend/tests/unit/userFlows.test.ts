import { describe, expect, it, vi } from "vitest";
import { createUserFlows, type UserProjection } from "../../src/modules/users";
const row: UserProjection = {
  id: "u",
  username: "ana",
  role: "Administrador",
  employeeId: null,
  isForcePasswordChange: true,
  mfaEnabled: false,
  lastLogin: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};
function fixture() {
  const state = {
    insideWithoutTriggers: false,
    createRanInside: false,
    updateRanInside: false,
    deleteRanInside: false,
  };
  const withoutTriggers = vi.fn(async <T>(run: () => Promise<T>): Promise<T> => {
    state.insideWithoutTriggers = true;
    try {
      return await run();
    } finally {
      state.insideWithoutTriggers = false;
    }
  });
  const repository = {
    list: vi.fn(async () => ({ users: [row], total: 1 })),
    create: vi.fn(async () => {
      state.createRanInside = state.insideWithoutTriggers;
      return row;
    }),
    update: vi.fn(async () => {
      state.updateRanInside = state.insideWithoutTriggers;
      return row;
    }),
    findUsername: vi.fn(async () => ({ username: "ana" })),
    delete: vi.fn(async () => {
      state.deleteRanInside = state.insideWithoutTriggers;
    }),
  };
  const audit = vi.fn(async () => {});
  const emit = vi.fn();
  const hash = vi.fn((password: string) => `hashed:${password}`);
  return {
    repository,
    audit,
    emit,
    hash,
    state,
    withoutTriggers,
    flows: createUserFlows({
      repository,
      audit,
      emit,
      hash,
      id: () => "new-id",
      withoutTriggers,
    }),
  };
}
describe("Spec 012 shared users flows", () => {
  it("normalizes creation and emits only the public result after audit", async () => {
    const f = fixture();
    const result = await f.flows.createUser(
      { username: "ANA", role: "Supervisor Elevado", password: "secret" },
      "admin",
    );
    expect(f.repository.create).toHaveBeenCalledWith({
      id: "new-id",
      username: "ana",
      role: "Administrador",
      passwordHash: "hashed:secret",
      employeeId: undefined,
      isForcePasswordChange: true,
    });
    expect(f.emit).toHaveBeenCalledWith(result);
    expect(result).not.toHaveProperty("passwordHash");
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_CREATE", actorUsername: "admin" }),
    );
  });
  it("runs mutations inside withoutTriggers so auto-audit does not duplicate the manual audit (spec 155)", async () => {
    const f = fixture();
    await f.flows.createUser({ username: "ana", role: "Usuario", password: "secret" }, "admin");
    await f.flows.updateUser("u", { password: "changed" }, "admin");
    await f.flows.deleteUser("u", "admin");
    expect(f.withoutTriggers).toHaveBeenCalledTimes(3);
    expect(f.state.createRanInside).toBe(true);
    expect(f.state.updateRanInside).toBe(true);
    expect(f.state.deleteRanInside).toBe(true);
  });
  it("password change clears forced flag unless explicitly overridden", async () => {
    const f = fixture();
    await f.flows.updateUser("u", { password: "changed", employeeId: "" }, "admin");
    expect(f.repository.update).toHaveBeenLastCalledWith("u", {
      passwordHash: "hashed:changed",
      isForcePasswordChange: false,
      employeeId: "",
    });
    await f.flows.updateUser(
      "u",
      { password: "changed", mustChangePassword: false, isForcePasswordChange: true },
      "admin",
    );
    expect(f.repository.update).toHaveBeenLastCalledWith("u", {
      passwordHash: "hashed:changed",
      isForcePasswordChange: true,
    });
  });
  it("failed persistence does not audit or emit success", async () => {
    const f = fixture();
    f.repository.delete.mockRejectedValue(new Error("missing"));
    await expect(f.flows.deleteUser("u", "admin")).rejects.toThrow("missing");
    expect(f.audit).not.toHaveBeenCalled();
    expect(f.emit).not.toHaveBeenCalled();
  });
  it("deletion emits the legacy tombstone", async () => {
    const f = fixture();
    await f.flows.deleteUser("u", "admin");
    expect(f.emit).toHaveBeenCalledWith({ id: "u", isDeleted: true });
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "WARNING", details: { id: "u", username: "ana" } }),
    );
  });
  it("list projects public users and retains sync metadata", async () => {
    const f = fixture();
    const result = await f.flows.getAllUsers({ page: 2, pageSize: 10, search: "ana" });
    expect(f.repository.list).toHaveBeenCalledWith({ page: 2, pageSize: 10, search: "ana" });
    expect(result).toMatchObject({
      total: 1,
      isPaginated: true,
      users: [{ role: "Administrador", syncStatus: "synced", lastModified: 0, isDeleted: false }],
    });
    expect(result.users[0]).not.toHaveProperty("isForcePasswordChange");
  });
  it("audit failure preserves the legacy persist-before-audit ordering without emitting", async () => {
    const f = fixture();
    f.audit.mockRejectedValue(new Error("audit failed"));
    await expect(
      f.flows.createUser({ username: "ana", role: "Usuario", password: "secret" }, "admin"),
    ).rejects.toThrow("audit failed");
    expect(f.repository.create).toHaveBeenCalledTimes(1);
    expect(f.emit).not.toHaveBeenCalled();
  });
  it("supports employeeId: null on update and blocks Administrador from deleting Super_Administrador", async () => {
    const f = fixture();
    await f.flows.updateUser("u", { employeeId: null }, "admin");
    expect(f.repository.update).toHaveBeenCalledWith("u", { employeeId: null });

    f.repository.findUsername.mockResolvedValueOnce({
      username: "root",
      role: "Super_Administrador",
    } as never);
    await expect(f.flows.deleteUser("u-admin", "elevated", "Administrador")).rejects.toThrow(
      "No puede eliminar usuarios Super_Administrador",
    );
    expect(f.repository.delete).not.toHaveBeenCalled();
  });
});
