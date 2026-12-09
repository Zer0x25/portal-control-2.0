import { describe, expect, it } from "vitest";
import { effectivePermissions, hasAnyPermission, hasPermission } from "../../utils/permissions";
import type { User } from "../../types/user";

const asUser = (role: User["role"], permissions?: string[]): User =>
  ({ id: "u1", username: "u", role, permissions }) as User;

describe("effectivePermissions (spec 124 AC7)", () => {
  it("usa los permisos de sesión cuando existen, aunque el rol difiera", () => {
    const user = asUser("Usuario", ["records.read", "custom.perm"]);
    expect(hasPermission(user, "custom.perm")).toBe(true);
    expect(hasPermission(user, "users.read")).toBe(false);
  });

  it("sin permisos en sesión deriva del rol (fallback legacy)", () => {
    expect(hasPermission(asUser("Super_Administrador"), "permissions.manage")).toBe(true);
    expect(hasPermission(asUser("Administrador"), "permissions.manage")).toBe(false);
    expect(hasPermission(asUser("Administrador"), "users.read")).toBe(true);
    expect(hasPermission(asUser("Fiscalizador"), "audit.read")).toBe(true);
    expect(hasPermission(asUser("Fiscalizador"), "users.read")).toBe(false);
    expect(hasPermission(asUser("Usuario"), "records.read")).toBe(true);
    expect(hasPermission(asUser("Usuario"), "leaves.read")).toBe(false);
  });

  it("hasAnyPermission y nulos son fail-closed", () => {
    expect(hasAnyPermission(asUser("Reloj_Control"), ["meters.read", "users.read"])).toBe(true);
    expect(hasAnyPermission(undefined, ["records.read"])).toBe(false);
    expect(effectivePermissions(null)).toEqual([]);
  });
});
