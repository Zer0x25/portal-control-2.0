import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  PERMISSION_KEYS,
  permissionsForRole,
  roleHasPermission,
} from "../../src/platform/fastify/permissions/catalog";
import {
  codePermissionResolver,
  subjectHasPermission,
} from "../../src/platform/fastify/permissions/resolver";
import {
  requireAnyPermission,
  requirePermission,
} from "../../src/platform/fastify/permissions/guard";

const has = (role: string, permission: string) => roleHasPermission(role, permission);

describe("catálogo de permisos (spec 124 AC1/AC11)", () => {
  it("claves únicas con formato recurso:acción y metadatos completos", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of PERMISSIONS) {
      expect(p.key).toMatch(/^[a-zA-Z]+\.[a-zA-Z]+$/);
      expect(p.description.length).toBeGreaterThan(0);
      expect(p.category.length).toBeGreaterThan(0);
      expect(p.roles.length).toBeGreaterThan(0);
    }
  });

  it("todo permiso está asignado al menos a un rol legacy o es solo-kiosco", () => {
    for (const p of PERMISSIONS) {
      const legacy = p.roles.filter((r) => r !== "Kiosk_Employee");
      expect(
        legacy.length > 0 || p.key === "kiosk.punch" || p.key === "records.readOwn",
        p.key,
      ).toBe(true);
    }
  });

  it("Super_Administrador tiene todo el personal; roles desconocidos, ninguno", () => {
    const staff = PERMISSION_KEYS.filter((k) => k !== "kiosk.punch" && k !== "records.readOwn");
    expect(staff.every((k) => has("Super_Administrador", k))).toBe(true);
    expect(permissionsForRole("Archivado")).toEqual([]);
    expect(permissionsForRole("RolInexistente")).toEqual([]);
    expect(permissionsForRole(undefined)).toEqual([]);
  });
});

describe("equivalencia con la matriz vigente (spec 124 AC3)", () => {
  it("records: lectura abierta, punch sin Supervisor/Fiscalizador, escritura SA/AD/RC", () => {
    for (const role of ["Usuario", "Fiscalizador", "Supervisor"]) {
      expect(has(role, "records.read"), role).toBe(true);
    }
    expect(has("Supervisor", "records.punch")).toBe(false);
    expect(has("Fiscalizador", "records.punch")).toBe(false);
    expect(has("Usuario", "records.punch")).toBe(true);
    expect(has("Reloj_Control", "records.write")).toBe(true);
    expect(has("Supervisor", "records.write")).toBe(false);
    expect(has("Fiscalizador", "records.indicators")).toBe(true);
    expect(has("Usuario", "records.indicators")).toBe(false);
    expect(has("Fiscalizador", "records.integrityVerify")).toBe(false);
  });

  it("módulos operativos con exclusiones históricas (meters/shiftReports sin Supervisor)", () => {
    expect(has("Supervisor", "meters.read")).toBe(false);
    expect(has("Supervisor", "shiftReports.read")).toBe(false);
    expect(has("Reloj_Control", "meters.write")).toBe(true);
    expect(has("Supervisor", "notes.read")).toBe(true);
    expect(has("Fiscalizador", "kpis.read")).toBe(false);
    expect(has("Reloj_Control", "kpis.read")).toBe(true);
  });

  it("leaves: lectura sin Usuario, escritura SA/AD/SU", () => {
    expect(has("Usuario", "leaves.read")).toBe(false);
    expect(has("Fiscalizador", "leaves.read")).toBe(true);
    expect(has("Reloj_Control", "leaves.write")).toBe(false);
    expect(has("Supervisor", "leaves.write")).toBe(true);
  });

  it("turnos y feriados: escritura SA/AD/SU; Reloj_Control solo lee", () => {
    expect(has("Reloj_Control", "shifts.write")).toBe(false);
    expect(has("Reloj_Control", "holidays.write")).toBe(false);
    expect(has("Supervisor", "shifts.write")).toBe(true);
    expect(has("Usuario", "holidays.read")).toBe(true);
  });

  it("elevados y sistema: users/email/audit SA-AD; configs.write y admin solo SA", () => {
    expect(has("Administrador", "users.write")).toBe(true);
    expect(has("Administrador", "configs.readSensitive")).toBe(true);
    expect(has("Supervisor", "configs.readSensitive")).toBe(false);
    expect(has("Administrador", "configs.write")).toBe(false);
    expect(has("Administrador", "admin.restore")).toBe(false);
    expect(has("Administrador", "email.write")).toBe(true);
    expect(has("Fiscalizador", "audit.read")).toBe(true);
    expect(has("Fiscalizador", "audit.write")).toBe(false);
    expect(has("Reloj_Control", "audit.read")).toBe(false);
  });

  it("credenciales: el kiosco solo marca y lee lo propio", () => {
    expect(permissionsForRole("Kiosk_Employee")).toEqual(["records.readOwn", "kiosk.punch"]);
  });

  it("páginas: defaults equivalentes a los requiredRoles previos (spec 126 AC1)", () => {
    expect(has("Reloj_Control", "pages.dashboard")).toBe(true);
    expect(has("Administrador", "pages.dashboard")).toBe(true);
    expect(has("Supervisor", "pages.dashboard")).toBe(false);
    expect(has("Usuario", "pages.dashboard")).toBe(false);
    expect(has("Fiscalizador", "pages.dashboard")).toBe(false);

    expect(has("Supervisor", "pages.supervisor")).toBe(true);
    expect(has("Reloj_Control", "pages.supervisor")).toBe(false);
    expect(has("Usuario", "pages.supervisor")).toBe(false);

    for (const role of [
      "Super_Administrador",
      "Administrador",
      "Supervisor",
      "Reloj_Control",
      "Fiscalizador",
    ]) {
      expect(has(role, "pages.communications"), role).toBe(true);
    }
    expect(has("Usuario", "pages.communications")).toBe(false);

    expect(has("Usuario", "pages.workerPortal")).toBe(true);
    expect(has("Supervisor", "pages.workerPortal")).toBe(false);
    // Salvedad spec 126 AC3: SA tiene todo el staff, incluido el portal.
    expect(has("Super_Administrador", "pages.workerPortal")).toBe(true);
  });

  it("records.export: defaults ALL_AUTH como los exports previos (spec 126 AC5)", () => {
    for (const role of [
      "Super_Administrador",
      "Administrador",
      "Supervisor",
      "Reloj_Control",
      "Fiscalizador",
      "Usuario",
    ]) {
      expect(has(role, "records.export"), role).toBe(true);
    }
    expect(has("Kiosk_Employee", "records.export")).toBe(false);
  });

  it("permisos sensibles declarados requiresMfa (activación en Fase 6)", () => {
    const sensitive = PERMISSIONS.filter((p) => p.requiresMfa).map((p) => p.key);
    expect(sensitive).toEqual(
      expect.arrayContaining([
        "admin.restore",
        "admin.passwordReset",
        "admin.restart",
        "maintenance.clearDatabase",
        "permissions.manage",
      ]),
    );
  });
});

describe("resolver y guard (spec 124 AC2)", () => {
  it("codePermissionResolver deriva del catálogo por rol", async () => {
    await expect(codePermissionResolver.resolve({ role: "Supervisor" })).resolves.toContain(
      "corrections.resolve",
    );
    await expect(codePermissionResolver.resolve({ role: "Usuario" })).resolves.not.toContain(
      "users.read",
    );
  });

  it("requirePermission deriva del rol cuando permissions no está decorado", async () => {
    const guard = requirePermission("users.read") as unknown as (req: unknown) => Promise<void>;
    await expect(guard({ user: { role: "Administrador" } })).resolves.toBeUndefined();
    await expect(guard({ user: { role: "Usuario" } })).rejects.toThrow(/users\.read/);
    await expect(guard({ user: undefined })).rejects.toThrow(/Acceso denegado/);
  });

  it("permissions decorado manda sobre el rol (modo db)", async () => {
    const subject = { role: "Super_Administrador", permissions: [] as string[] };
    expect(subjectHasPermission(subject, "admin.restore")).toBe(false);
    const granted = { role: "Usuario", permissions: ["users.read"] };
    expect(subjectHasPermission(granted, "users.read")).toBe(true);
  });

  it("permisos sensibles exigen MFA habilitado (rollback con PERMISSIONS_REQUIRE_MFA=false)", async () => {
    const guard = requirePermission("admin.restore") as unknown as (req: unknown) => Promise<void>;
    await expect(
      guard({ user: { role: "Super_Administrador", mfaEnabled: false } }),
    ).rejects.toThrow(/requiere MFA/);
    await expect(
      guard({ user: { role: "Super_Administrador", mfaEnabled: true } }),
    ).resolves.toBeUndefined();

    const previous = process.env.PERMISSIONS_REQUIRE_MFA;
    process.env.PERMISSIONS_REQUIRE_MFA = "false";
    try {
      await expect(
        guard({ user: { role: "Super_Administrador", mfaEnabled: false } }),
      ).resolves.toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env.PERMISSIONS_REQUIRE_MFA;
      else process.env.PERMISSIONS_REQUIRE_MFA = previous;
    }

    // Permiso no sensible no exige MFA.
    const read = requirePermission("records.read") as unknown as (req: unknown) => Promise<void>;
    await expect(read({ user: { role: "Usuario", mfaEnabled: false } })).resolves.toBeUndefined();
  });

  it("en NODE_ENV=development la exigencia MFA no bloquea (modo dev local)", async () => {
    const guard = requirePermission("admin.restore") as unknown as (req: unknown) => Promise<void>;
    const previousNodeEnv = process.env.NODE_ENV;
    const previousRequireMfa = process.env.PERMISSIONS_REQUIRE_MFA;
    process.env.NODE_ENV = "development";
    // Ni siquiera con la exigencia activada explícitamente bloquea en dev.
    process.env.PERMISSIONS_REQUIRE_MFA = "true";
    try {
      await expect(
        guard({ user: { role: "Super_Administrador", mfaEnabled: false } }),
      ).resolves.toBeUndefined();
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousRequireMfa === undefined) delete process.env.PERMISSIONS_REQUIRE_MFA;
      else process.env.PERMISSIONS_REQUIRE_MFA = previousRequireMfa;
    }
    // Fuera de development vuelve a exigir MFA (fail-closed).
    await expect(
      guard({ user: { role: "Super_Administrador", mfaEnabled: false } }),
    ).rejects.toThrow(/requiere MFA/);
  });

  it("requireAnyPermission acepta punch de staff o de kiosco", async () => {
    const guard = requireAnyPermission("records.punch", "kiosk.punch") as unknown as (
      req: unknown,
    ) => Promise<void>;
    await expect(guard({ user: { role: "Kiosk_Employee" } })).resolves.toBeUndefined();
    await expect(guard({ user: { role: "Fiscalizador" } })).rejects.toThrow(/Acceso denegado/);
  });
});
