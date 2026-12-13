import { describe, expect, it, vi } from "vitest";
import { permissionUsageTracker } from "../../src/services/permissions/permissionUsageTracker";
import { auditService } from "../../src/services/auditService";
import {
  conditionalPermission,
  requireAnyPermission,
  requirePermission,
} from "../../src/platform/fastify/permissions/guard";
import {
  getHookNote,
  getHookPermissions,
  permissionRouteIndex,
  recordPermissionRoute,
  resetPermissionRouteIndex,
} from "../../src/platform/fastify/permissions/routeIndex";

describe("etiquetado de guards de permisos (spec 125 AC1)", () => {
  it("requirePermission adjunta el permiso declarado al hook", () => {
    expect(getHookPermissions(requirePermission("records.write"))).toEqual(["records.write"]);
  });

  it("requireAnyPermission adjunta el arreglo completo", () => {
    expect(getHookPermissions(requireAnyPermission("records.punch", "kiosk.punch"))).toEqual([
      "records.punch",
      "kiosk.punch",
    ]);
  });

  it("conditionalPermission etiqueta permiso y nota sin autorizar (spec 126 AC4)", async () => {
    const hook = conditionalPermission("users.write", "o el propio usuario (solo su contraseña)");
    expect(getHookPermissions(hook)).toEqual(["users.write"]);
    expect(getHookNote(hook)).toBe("o el propio usuario (solo su contraseña)");
    await expect(
      (hook as (req: unknown, reply: unknown) => Promise<unknown>)({}, {}),
    ).resolves.toBeUndefined();
    expect(getHookNote(requirePermission("records.read"))).toBeUndefined();
    expect(getHookNote(undefined)).toBeUndefined();
  });

  it("un hook sin etiquetar (p. ej. authenticate) no aporta permisos", () => {
    const authenticate = async () => undefined;
    expect(getHookPermissions(authenticate)).toEqual([]);
    expect(getHookPermissions(undefined)).toEqual([]);
    expect(getHookPermissions(null)).toEqual([]);
    expect(getHookPermissions("no-función")).toEqual([]);
  });

  it("ignora etiquetas con valores fuera del tipo esperado", () => {
    const fake = Object.assign(async () => undefined, { requiredPermissions: "records.read" });
    expect(getHookPermissions(fake)).toEqual([]);
    const mixed = Object.assign(async () => undefined, {
      requiredPermissions: ["records.read", 42, null],
    });
    expect(getHookPermissions(mixed)).toEqual(["records.read"]);
  });
});

describe("índice de rutas en memoria (spec 125 AC1, AC2)", () => {
  it("registra entradas y el reset por build las limpia", () => {
    resetPermissionRouteIndex();
    recordPermissionRoute({
      method: "GET",
      url: "/api/records",
      authenticated: true,
      permissions: ["records.read"],
    });
    recordPermissionRoute({
      method: "GET",
      url: "/api/health",
      authenticated: false,
      permissions: [],
    });
    expect(permissionRouteIndex.routes).toHaveLength(2);
    expect(permissionRouteIndex.routes[0]?.permissions).toEqual(["records.read"]);
    expect(permissionRouteIndex.routes[1]?.authenticated).toBe(false);
    resetPermissionRouteIndex();
    expect(permissionRouteIndex.routes).toEqual([]);
  });
});

describe("registro de uso en el guard (spec 128, AC1)", () => {
  const fakeRequest = (permissions: string[]) =>
    ({ user: { role: "Usuario", permissions } }) as never;

  it("registra el permiso tras autorizar con requirePermission", async () => {
    const spy = vi.spyOn(permissionUsageTracker, "record").mockImplementation(() => undefined);
    try {
      const hook = requirePermission("records.read");
      await (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
        fakeRequest(["records.read"]),
        {},
      );
      expect(spy).toHaveBeenCalledWith("records.read");
    } finally {
      spy.mockRestore();
    }
  });

  it("en requireAnyPermission cuenta solo los permisos satisfechos", async () => {
    const spy = vi.spyOn(permissionUsageTracker, "record").mockImplementation(() => undefined);
    try {
      const hook = requireAnyPermission("records.punch", "kiosk.punch");
      await (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
        fakeRequest(["records.punch"]),
        {},
      );
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith("records.punch");
    } finally {
      spy.mockRestore();
    }
  });

  it("no registra nada cuando la autorización es denegada", async () => {
    const spy = vi.spyOn(permissionUsageTracker, "record").mockImplementation(() => undefined);
    try {
      const hook = requirePermission("records.write");
      await expect(
        (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
          fakeRequest(["records.read"]),
          {},
        ),
      ).rejects.toThrow();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("auditoría de denegaciones en el guard (spec 156, AC2)", () => {
  const deniedRequest = (user: Record<string, unknown>) =>
    ({
      user: { username: "alice", role: "Usuario", ...user },
      method: "POST",
      url: "/api/records?token=secret",
      routeOptions: { url: "/api/records" },
    }) as never;

  it("registra PERMISSION_DENIED con actor, permiso y ruta sin query string", async () => {
    const spy = vi.spyOn(auditService, "log").mockResolvedValue(undefined);
    try {
      const hook = requirePermission("records.write");
      await expect(
        (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
          deniedRequest({ permissions: ["records.read"] }),
          {},
        ),
      ).rejects.toThrow("Acceso denegado");
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUsername: "alice",
          action: "PERMISSION_DENIED",
          category: "SECURITY",
          severity: "WARNING",
          outcome: "BLOCKED",
          details: expect.objectContaining({
            permissions: ["records.write"],
            reason: "missing_permission",
            method: "POST",
            path: "/api/records",
          }),
        }),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("registra el corte por MFA como missing_mfa", async () => {
    const spy = vi.spyOn(auditService, "log").mockResolvedValue(undefined);
    try {
      const hook = requirePermission("admin.restore");
      await expect(
        (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
          deniedRequest({ permissions: ["admin.restore"], mfaEnabled: false }),
          {},
        ),
      ).rejects.toThrow("requiere MFA");
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "PERMISSION_DENIED",
          details: expect.objectContaining({
            reason: "missing_mfa",
            permissions: ["admin.restore"],
          }),
        }),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("no audita denegación cuando la autorización pasa", async () => {
    const usageSpy = vi.spyOn(permissionUsageTracker, "record").mockImplementation(() => undefined);
    const auditSpy = vi.spyOn(auditService, "log").mockResolvedValue(undefined);
    try {
      const hook = requirePermission("records.read");
      await (hook as (req: unknown, reply: unknown) => Promise<unknown>)(
        deniedRequest({ permissions: ["records.read"] }),
        {},
      );
      expect(auditSpy).not.toHaveBeenCalled();
    } finally {
      usageSpy.mockRestore();
      auditSpy.mockRestore();
    }
  });
});
