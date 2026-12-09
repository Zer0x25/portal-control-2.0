import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createFastifyRuntime } from "../../src/fastify/runtime";
import { prismaDirect } from "../../src/services/db";
import { AuthService } from "../../src/services/AuthService";
import { seedPermissionCatalog } from "../../src/services/permissions/seedCatalog";
import { permissionUsageTracker } from "../../src/services/permissions/permissionUsageTracker";
import { assertConnectedToTestDb, resetIntegrationDb } from "../integration/_support/testDb";

let fastify: FastifyInstance;
let adminToken = "";
let userToken = "";

async function user(username: string, role: "Super_Administrador" | "Usuario") {
  const saved = await prismaDirect.user.create({
    data: {
      username,
      role,
      passwordHash: "test-only",
      // permissions.manage es sensible: exige MFA (spec 124 AC8).
      mfaEnabled: role === "Super_Administrador",
    },
  });
  const access = (
    await AuthService.createSession(saved.id, saved.username, saved.role, undefined, "spec124")
  ).token;
  return { saved, access };
}

beforeAll(async () => {
  await assertConnectedToTestDb();
  fastify = createFastifyRuntime({
    allowedOrigins: [],
    trustProxy: 1,
    rateLimit: { max: 5000, timeWindow: 900000 },
    logger: false,
  });
  await fastify.ready();
});

beforeEach(async () => {
  await resetIntegrationDb();
  adminToken = (await user("matrix-admin", "Super_Administrador")).access;
  userToken = (await user("matrix-user", "Usuario")).access;
  // Sembrar después de crear usuarios: el backfill les asigna su rol DB.
  await seedPermissionCatalog(prismaDirect);
});

afterAll(async () => {
  await resetIntegrationDb();
  await fastify.close();
});

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("Spec124 permission matrix API", () => {
  it("GET matrix como Super_Administrador devuelve la matriz sembrada", async () => {
    const res = await fastify.inject({
      url: "/api/admin/permissions/matrix",
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.source).toBe("db");
    const sa = body.data.roles.find((r: { key: string }) => r.key === "Super_Administrador");
    expect(sa.permissions).toContain("permissions.manage");
  });

  it("GET matrix incluye el índice de rutas derivado de los guards (spec 125)", async () => {
    const res = await fastify.inject({
      url: "/api/admin/permissions/matrix",
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const routes: {
      method: string;
      url: string;
      authenticated: boolean;
      permissions: string[];
      note?: string;
    }[] = res.json().data.routes;
    expect(routes.length).toBeGreaterThan(100);
    const byRoute = (method: string, url: string) =>
      routes.find((r) => r.method === method && r.url === url);
    expect(byRoute("GET", "/api/records")?.permissions).toEqual([
      "records.read",
      "records.readOwn",
    ]);
    expect(byRoute("POST", "/api/records/punch")?.permissions).toEqual([
      "records.punch",
      "kiosk.punch",
    ]);
    expect(byRoute("GET", "/api/admin/permissions/matrix")?.permissions).toEqual([
      "permissions.read",
    ]);
    // Spec 126: PUTs contextuales etiquetados y exports con permiso propio.
    const putUser = byRoute("PUT", "/api/users/:id");
    expect(putUser?.permissions).toEqual(["users.write"]);
    expect(putUser?.note).toContain("propio usuario");
    const putEmployee = byRoute("PUT", "/api/employees/:id");
    expect(putEmployee?.permissions).toEqual(["employees.write"]);
    expect(putEmployee?.note).toContain("kiosco");
    for (const url of [
      "/api/export/calendar-pdf",
      "/api/export/report-pdf",
      "/api/export/report-excel",
    ]) {
      expect(byRoute("GET", url)?.permissions, url).toEqual(["records.export"]);
    }
    const health = byRoute("GET", "/api/health");
    expect(health?.permissions).toEqual([]);
    expect(health?.authenticated).toBe(false);
  });

  it("GET matrix sin permissions.read responde 403", async () => {
    const res = await fastify.inject({
      url: "/api/admin/permissions/matrix",
      headers: auth(userToken),
    });
    expect(res.statusCode).toBe(403);
  });

  it("PUT actualiza un rol, audita el diff y sube la revisión", async () => {
    const before = await fastify.inject({
      url: "/api/admin/permissions/matrix",
      headers: auth(adminToken),
    });
    const usuarioBefore = before
      .json()
      .data.roles.find((r: { key: string }) => r.key === "Usuario");
    const revisionBefore = (await prismaDirect.permissionRevision.findUnique({ where: { id: 1 } }))!
      .revision;

    const res = await fastify.inject({
      method: "PUT",
      url: "/api/admin/permissions/roles/Usuario",
      headers: auth(adminToken),
      payload: { permissions: [...usuarioBefore.permissions, "users.read"] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.added).toEqual(["users.read"]);

    const revisionAfter = (await prismaDirect.permissionRevision.findUnique({ where: { id: 1 } }))!
      .revision;
    expect(revisionAfter).toBe(revisionBefore + 1n);

    const audit = await prismaDirect.auditLog.findFirst({
      where: { action: "PERMISSION_MATRIX_UPDATED" },
    });
    expect(audit).not.toBeNull();
  });

  it("PUT sin permissions.manage en Super_Administrador responde 400", async () => {
    const res = await fastify.inject({
      method: "PUT",
      url: "/api/admin/permissions/roles/Super_Administrador",
      headers: auth(adminToken),
      payload: { permissions: ["records.read"] },
    });
    expect(res.statusCode).toBe(400);
  });

  it("PUT con permiso fuera del catálogo responde 400 y rol inexistente 404", async () => {
    const badPermission = await fastify.inject({
      method: "PUT",
      url: "/api/admin/permissions/roles/Usuario",
      headers: auth(adminToken),
      payload: { permissions: ["no.existe"] },
    });
    expect(badPermission.statusCode).toBe(400);

    const badRole = await fastify.inject({
      method: "PUT",
      url: "/api/admin/permissions/roles/RolFantasma",
      headers: auth(adminToken),
      payload: { permissions: ["records.read"] },
    });
    expect(badRole.statusCode).toBe(404);
  });

  it("el uso registrado en el guard se refleja en la matriz tras el flush (spec 128)", async () => {
    // Token admin: el de Usuario se crea antes del seed y su snapshot de
    // permisos puede venir de la caché del resolver entre tests (403 en CI).
    for (let i = 0; i < 2; i += 1) {
      const res = await fastify.inject({ url: "/api/records", headers: auth(adminToken) });
      expect(res.statusCode).toBe(200);
    }
    await permissionUsageTracker.flush();

    const res = await fastify.inject({
      url: "/api/admin/permissions/matrix",
      headers: auth(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const permissions: {
      key: string;
      usage: { lastUsedAt: string | null; useCount: number };
    }[] = res.json().data.permissions;
    const recordsRead = permissions.find((p) => p.key === "records.read");
    expect(recordsRead?.usage.useCount).toBeGreaterThanOrEqual(2);
    expect(recordsRead?.usage.lastUsedAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(recordsRead?.usage.lastUsedAt ?? ""))).toBe(false);
    // Todo permiso declara usage (forma estable, AC3).
    for (const permission of permissions) {
      expect(typeof permission.usage.useCount).toBe("number");
    }
  });

  it("PUT como Usuario responde 403 aunque el rol tenga el permiso en BD", async () => {
    const res = await fastify.inject({
      method: "PUT",
      url: "/api/admin/permissions/roles/Usuario",
      headers: auth(userToken),
      payload: { permissions: ["records.read"] },
    });
    expect(res.statusCode).toBe(403);
  });
});
