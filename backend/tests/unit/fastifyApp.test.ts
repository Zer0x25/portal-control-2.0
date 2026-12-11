import { afterEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { FastifyInstance } from "fastify";
import {
  buildFastifyApp,
  type FastifyConfig,
  type FastifyDependencies,
} from "../../src/platform/fastify/app";
import {
  createAuthenticate,
  createAuthFlows,
  verifyAccessToken,
  type AuthUser,
} from "../../src/modules/auth";
import { createHolidayCommands } from "../../src/modules/holidays";
import { requestContext } from "../../src/utils/context";
import { Prisma } from "../../src/generated/prisma/client";
import { permissionsForRole } from "../../src/platform/fastify/permissions/catalog";

const secret = "test-only-fastify-http-secret";
const apps: FastifyInstance[] = [];
const body = { date: "2026-10-10", name: "Feriado de prueba", type: "Nacional" };
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function fixture(config: Partial<FastifyConfig> = {}) {
  const users = new Map<string, AuthUser>();
  const sessions = new Map<
    string,
    { id: string; userId: string; lastActive: Date; expiresAt: Date }
  >();
  const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
  function token(username = "supervisor", role = "Supervisor", claimRole = role) {
    const user = { id: username, username, role, employeeId: null, mfaEnabled: true };
    users.set(username, user);
    const value = jwt.sign({ ...user, role: claimRole }, secret, { expiresIn: "1h" });
    sessions.set(hash(value), {
      id: username,
      userId: username,
      lastActive: new Date(),
      expiresAt: new Date(Date.now() + 3600000),
    });
    return value;
  }
  const seenContexts: (string | undefined)[] = [];
  const trackWrite = async <T>(data: T) => {
    seenContexts.push(requestContext.getStore()?.username);
    await new Promise((resolve) => setTimeout(resolve, 2));
    seenContexts.push(requestContext.getStore()?.username);
    return data;
  };
  const repository = {
    create: vi.fn(
      async (data: {
        id: string;
        date: string;
        name: string;
        type: string;
        isRenounceable: boolean;
      }) => trackWrite({ ...data, createdAt: new Date(0), updatedAt: new Date(0) }),
    ),
    updateById: vi.fn(
      async (
        id: string,
        data: { date: string; name: string; type: string; isRenounceable: boolean },
      ) => trackWrite({ id, ...data, createdAt: new Date(0), updatedAt: new Date(0) }),
    ),
    upsertByDate: vi.fn(
      async (data: {
        id: string;
        date: string;
        name: string;
        type: string;
        isRenounceable: boolean;
      }) => trackWrite({ ...data, createdAt: new Date(0), updatedAt: new Date(0) }),
    ),
    findSummary: vi.fn(async () => ({ date: body.date, name: body.name })),
    delete: vi.fn(async () => ({})),
  };
  const audit = vi.fn(async () => {});
  const emit = vi.fn();
  const provider = {
    list: vi.fn(async () => [{ date: body.date, title: body.name, inalienable: true }]),
  };
  const commands = createHolidayCommands({
    repository,
    provider,
    audit,
    emit,
    year: () => 2026,
    id: () => "holiday-id",
  });
  const deps: FastifyDependencies = {
    authenticate: createAuthenticate({
      verify: (value) => verifyAccessToken(value, secret),
      hash,
      now: () => new Date(),
      sessions: {
        find: async (key) => sessions.get(key) ?? null,
        remove: async (id) => {
          for (const [key, value] of sessions) if (value.id === id) sessions.delete(key);
        },
        touch: async () => {},
      },
      users: { find: async (id) => users.get(id) ?? null },
    }),
    auth: {
      inspectFailures: async () => null,
      flows: createAuthFlows({
        service: {
          authenticate: async () => ({ success: false, reason: "INVALID_CREDENTIALS" }),
          generateMFAPendingToken: () => "pending",
          manageSessionLimit: async () => {},
          createSession: async () => ({ token: "token", role: "Usuario" }),
          verifyKioskPin: async () => ({ success: false, reason: "NOT_FOUND" }),
          revokeSession: async () => {},
          setupMFA: async () => ({ qrCode: "qr", secret: "secret" }),
          confirmMFASetup: async () => false,
          validateMFALogin: async () => ({ success: false }),
        },
        failures: { record: async () => {}, clear: async () => {} },
        audit: async () => {},
        log: () => {},
        resolvePermissions: async ({ role }) => permissionsForRole(role),
      }),
    },
    holidays: {
      getHolidays: vi.fn(async () => []),
      upsertHoliday: commands.upsert,
      bulkUpsertHolidays: commands.bulk,
      deleteHoliday: commands.delete,
      syncExternalHolidays: commands.sync,
    },
    users: {
      getAllUsers: vi.fn(async () => ({ users: [], total: 0, isPaginated: false })),
      createUser: vi.fn(),
      updateUser: vi.fn(),
      deleteUser: vi.fn(),
    },
    importExport: {
      preview: vi.fn(),
      pdf: vi.fn(),
      shiftPdf: vi.fn(),
      prepareExcel: vi.fn(),
      excel: vi.fn(),
    },
    meters: { list: vi.fn(), create: vi.fn() },
    admin: {
      stats: vi.fn().mockResolvedValue({}),
      diagnosis: vi.fn(),
      insights: vi.fn(),
      status: vi.fn(),
      backups: vi.fn(),
      autoClose: vi.fn(),
      accountingClose: vi.fn(),
      resetPassword: vi.fn(),
      purge: vi.fn(),
      backup: vi.fn(),
      restore: vi.fn(),
      restart: vi.fn(),
    },
    maintenanceFlows: {
      clear: vi.fn(),
      seed: vi.fn(),
      startJob: vi.fn(),
      pauseJob: vi.fn(),
      resumeJob: vi.fn(),
      stopJob: vi.fn(),
      status: vi.fn().mockResolvedValue({}),
      logs: vi.fn(),
    },
    audit: {
      list: vi.fn(),
      create: vi.fn(),
      cleanup: vi.fn(),
      status: vi.fn(),
      verify: vi.fn(),
      exportJson: vi.fn(),
      exportStream: vi.fn(),
    },
    notes: { list: vi.fn(), create: vi.fn(), archive: vi.fn(), remove: vi.fn() },
    configs: {
      time: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      set: vi.fn(),
      closure: vi.fn(),
      policy: vi.fn(),
      download: vi.fn(),
      upload: vi.fn(),
      storePolicy: vi.fn(),
      removeUploaded: vi.fn(),
    },
    emailReports: {
      verify: vi.fn(),
      saveConfig: vi.fn(),
      config: vi.fn(),
      rules: vi.fn(),
      saveRules: vi.fn(),
      send: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      toggle: vi.fn(),
    },
    kpis: { summary: vi.fn(), detailed: vi.fn(), overview: vi.fn(), daily: vi.fn() },
    shiftReports: { list: vi.fn(), save: vi.fn(), exportStream: vi.fn() },
    leaves: { list: vi.fn(), upsert: vi.fn(), delete: vi.fn() },
    corrections: {
      list: vi.fn(),
      create: vi.fn(),
      updateStatus: vi.fn(),
      stats: vi.fn(),
      history: vi.fn(),
    },
    shifts: {
      patterns: vi.fn(),
      createPattern: vi.fn(),
      updatePattern: vi.fn(),
      deletePattern: vi.fn(),
      bulkPatterns: vi.fn(),
      assignments: vi.fn(),
      assign: vi.fn(),
      updateAssignment: vi.fn(),
      deleteAssignment: vi.fn(),
      bulkAssignments: vi.fn(),
      daily: vi.fn(),
      scheduled: vi.fn(),
      month: vi.fn(),
      matrix: vi.fn(),
      conflicts: vi.fn(),
      monthlyPlan: vi.fn(),
      saveMonthlyPlan: vi.fn(),
      suggest: vi.fn(),
    },
    records: {
      punch: vi.fn(),
      list: vi.fn(),
      save: vi.fn(),
      bulk: vi.fn(),
      delete: vi.fn(),
      autoClose: vi.fn(),
      verify: vi.fn(),
      resolve: vi.fn(),
      prepareExport: vi.fn(),
      exportJson: vi.fn(),
      exportStream: vi.fn(),
    },
    employees: {
      list: vi.fn(async () => []),
      create: vi.fn(),
      update: vi.fn(),
      bulk: vi.fn(),
      exportExcel: vi.fn(),
    },
    health: {
      checkDbReady: vi.fn(async () => true),
      getReadiness: vi.fn(() => ({
        status: "ready" as const,
        healthStatus: "healthy" as const,
        instanceId: "test-instance",
      })),
      getDetailedHealth: vi.fn(async () => ({ database: { status: "OK" } })),
    },
    maintenance: vi.fn(() => null),
    auditError: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  const app = buildFastifyApp(deps, {
    allowedOrigins: ["https://portal.test"],
    trustProxy: 1,
    rateLimit: { max: 5000, timeWindow: 900000 },
    logger: false,
    ...config,
  });
  apps.push(app);
  return { app, deps, repository, audit, emit, provider, token, sessions, hash, seenContexts };
}

describe("Fastify foundation with real JWT/session rules", () => {
  it.each([
    ["GET", "/api/holidays", undefined],
    ["POST", "/api/holidays", body],
    ["POST", "/api/holidays/bulk", [body]],
    ["POST", "/api/holidays/sync", { year: 2026 }],
    ["DELETE", "/api/holidays/id", undefined],
  ] as const)("rejects unauthenticated %s %s before effects", async (method, url, payload) => {
    const f = fixture();
    expect((await f.app.inject({ method, url, payload })).statusCode).toBe(401);
    expect(f.repository.create).not.toHaveBeenCalled();
    expect(f.repository.upsertByDate).not.toHaveBeenCalled();
    expect(f.repository.delete).not.toHaveBeenCalled();
    expect(f.provider.list).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON with stable parser error mapping", async () => {
    const f = fixture();
    const response = await f.app.inject({
      method: "POST",
      url: "/api/holidays",
      payload: "{broken",
      headers: { authorization: `Bearer ${f.token()}`, "content-type": "application/json" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe("INVALID_JSON");
    expect(f.repository.create).not.toHaveBeenCalled();
  });
  it("builds without listening or database activity", () => {
    const f = fixture();
    expect(f.app.server.listening).toBe(false);
    expect(f.repository.create).not.toHaveBeenCalled();
  });
  it("serves authenticated GET and legacy pagination mapping", async () => {
    const f = fixture();
    const response = await f.app.inject({
      url: "/api/holidays?page=2&pageSize=10&showArchived=true",
      headers: { authorization: `Bearer ${f.token()}` },
    });
    expect(response.statusCode).toBe(200);
    expect(f.deps.holidays.getHolidays).toHaveBeenCalledWith({
      page: 2,
      pageSize: 10,
      showArchived: true,
      since: undefined,
      search: undefined,
    });
  });
  it.each([
    undefined,
    "invalid",
    jwt.sign({ id: "u", username: "u", role: "Supervisor", exp: 1 }, secret),
    jwt.sign({ id: "u", username: "u", role: "Supervisor" }, "wrong-secret"),
    jwt.sign({ id: 42, username: "u", role: "Supervisor" }, secret),
  ])("rejects bad JWT before invoking GET (%s)", async (value) => {
    const f = fixture();
    const response = await f.app.inject({
      url: "/api/holidays",
      headers: value ? { authorization: `Bearer ${value}` } : {},
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().code).toBe("UNAUTHORIZED");
    expect(f.deps.holidays.getHolidays).not.toHaveBeenCalled();
  });
  it("rejects revoked and expired sessions", async () => {
    const f = fixture();
    const token = f.token();
    const session = f.sessions.get(f.hash(token))!;
    session.expiresAt = new Date(0);
    expect(
      (await f.app.inject({ url: "/api/holidays", headers: { authorization: `Bearer ${token}` } }))
        .statusCode,
    ).toBe(401);
    expect(f.sessions.has(f.hash(token))).toBe(false);
    expect(
      (await f.app.inject({ url: "/api/holidays", headers: { authorization: `Bearer ${token}` } }))
        .statusCode,
    ).toBe(401);
  });
  it.each([
    ["POST", "/api/holidays", body],
    ["POST", "/api/holidays/bulk", [body]],
    ["POST", "/api/holidays/sync", { year: 2026 }],
    ["DELETE", "/api/holidays/id", undefined],
  ] as const)(
    "uses persisted role to deny %s %s, with no effects",
    async (method, url, payload) => {
      const f = fixture();
      const response = await f.app.inject({
        method,
        url,
        payload,
        headers: { authorization: `Bearer ${f.token("reader", "Usuario", "Super_Administrador")}` },
      });
      expect(response.statusCode).toBe(403);
      expect(f.repository.create).not.toHaveBeenCalled();
      expect(f.repository.upsertByDate).not.toHaveBeenCalled();
      expect(f.repository.delete).not.toHaveBeenCalled();
      expect(f.provider.list).not.toHaveBeenCalled();
      expect(f.audit).not.toHaveBeenCalled();
      expect(f.emit).not.toHaveBeenCalled();
    },
  );
  it("creates/bulk/sync/deletes with actor, expected status and event", async () => {
    const f = fixture();
    const headers = { authorization: `Bearer ${f.token()}` };
    const created = await f.app.inject({
      method: "POST",
      url: "/api/holidays",
      payload: body,
      headers,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject(body);
    const bulk = await f.app.inject({
      method: "POST",
      url: "/api/holidays/bulk",
      payload: [body, { ...body, date: "2026-10-11" }],
      headers,
    });
    expect(bulk.statusCode).toBe(201);
    expect(bulk.json()).toEqual({ count: 2 });
    const sync = await f.app.inject({
      method: "POST",
      url: "/api/holidays/sync",
      payload: { year: 2026 },
      headers,
    });
    expect(sync.statusCode).toBe(200);
    expect(sync.json()).toEqual({ success: true, total: 1, year: 2026 });
    const deleted = await f.app.inject({
      method: "DELETE",
      url: "/api/holidays/holiday-id",
      headers,
    });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe("");
    expect(f.audit.mock.calls).toHaveLength(4);
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({ actorUsername: "supervisor", action: "HOLIDAY_DELETE" }),
    );
    expect(f.emit).toHaveBeenCalledWith({ id: "holiday-id", isDeleted: true });
  });
  it.each([
    ["/api/holidays", { ...body, name: "X" }],
    ["/api/holidays/bulk", [body, { ...body, date: "bad" }]],
    ["/api/holidays/sync", { year: 1999 }],
  ])("validates entire body before writing %s", async (url, payload) => {
    const f = fixture();
    const response = await f.app.inject({
      method: "POST",
      url,
      payload,
      headers: { authorization: `Bearer ${f.token()}` },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ success: false, code: "VALIDATION_ERROR" });
    expect(f.repository.create).not.toHaveBeenCalled();
    expect(f.repository.upsertByDate).not.toHaveBeenCalled();
    expect(f.provider.list).not.toHaveBeenCalled();
  });
  it("keeps request context isolated across concurrent awaits", async () => {
    const f = fixture();
    const actors: string[] = [];
    f.repository.create.mockImplementation(async (row) => {
      const before = requestContext.getStore()?.username;
      await new Promise((resolve) => setTimeout(resolve, before === "alice" ? 15 : 1));
      expect(requestContext.getStore()?.username).toBe(before);
      actors.push(before!);
      return { ...row, createdAt: new Date(0), updatedAt: new Date(0) };
    });
    const responses = await Promise.all(
      ["alice", "bob"].map((actor) =>
        f.app.inject({
          method: "POST",
          url: "/api/holidays",
          payload: body,
          headers: { authorization: `Bearer ${f.token(actor)}` },
        }),
      ),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([201, 201]);
    expect(actors.sort()).toEqual(["alice", "bob"]);
    expect(requestContext.getStore()).toBeUndefined();
  });
  it("attributes kiosk request context without requiring active session", async () => {
    const f = fixture();
    const headers = {
      authorization: `Bearer ${jwt.sign({ id: "k", username: "kiosk", role: "Kiosk_Employee" }, secret, { expiresIn: "2m" })}`,
    };
    vi.mocked(f.deps.records.punch).mockImplementation(async () => {
      expect(requestContext.getStore()?.username).toBe("kiosk");
      return { success: true, action: "entrada", timestamp: new Date().toISOString() } as never;
    });
    // spec 124 AC10: el token kiosco solo marca y lee lo propio.
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/api/records/punch",
          payload: { employeeId: "e1" },
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect((await f.app.inject({ url: "/api/records", headers })).statusCode).toBe(200);
    expect((await f.app.inject({ url: "/api/records/daily-attendance", headers })).statusCode).toBe(
      403,
    );
    expect(
      (await f.app.inject({ method: "POST", url: "/api/holidays", payload: body, headers }))
        .statusCode,
    ).toBe(403);
  });
  it("health bypasses maintenance and rate limits", async () => {
    const f = fixture({ rateLimit: { max: 1, timeWindow: 900000 } });
    vi.mocked(f.deps.maintenance).mockReturnValue({ type: "restore" });
    expect((await f.app.inject({ url: "/api/holidays" })).statusCode).toBe(503);
    expect((await f.app.inject({ url: "/api/holidays" })).statusCode).toBe(429);
    for (let i = 0; i < 3; i++)
      expect((await f.app.inject({ url: "/api/health/ready" })).statusCode).toBe(200);
    expect((await f.app.inject({ url: "/api/health" })).statusCode).toBe(200);
  });
  it("readiness and health expose database failure", async () => {
    const f = fixture();
    expect((await f.app.inject({ url: "/api/health/ready" })).json()).toEqual({
      status: "ready",
      healthStatus: "healthy",
      instanceId: "test-instance",
    });
    vi.mocked(f.deps.health.getReadiness).mockResolvedValueOnce({
      status: "ready",
      healthStatus: "degraded",
      instanceId: "test-instance",
    });
    expect((await f.app.inject({ url: "/api/health/ready" })).json()).toMatchObject({
      status: "ready",
      healthStatus: "degraded",
      instanceId: "test-instance",
    });
    vi.mocked(f.deps.health.checkDbReady).mockRejectedValue(new Error("db down"));
    expect((await f.app.inject({ url: "/api/health/ready" })).json()).toMatchObject({
      code: "NOT_READY",
    });
    expect(f.deps.health.getReadiness).toHaveBeenCalledTimes(2);
    vi.mocked(f.deps.health.getDetailedHealth).mockResolvedValue({ database: { status: "ERROR" } });
    expect((await f.app.inject({ url: "/api/health" })).statusCode).toBe(503);
  });
  it("enforces 1MiB body limit and 10MiB bulk override", async () => {
    const f = fixture();
    const headers = { authorization: `Bearer ${f.token()}` };
    const large = { ...body, name: "x".repeat(1024 * 1024) };
    expect(
      (await f.app.inject({ method: "POST", url: "/api/holidays", payload: large, headers }))
        .statusCode,
    ).toBe(413);
    expect(
      (await f.app.inject({ method: "POST", url: "/api/holidays/bulk", payload: [large], headers }))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/api/holidays/bulk",
          payload: [{ ...body, name: "x".repeat(10 * 1024 * 1024) }],
          headers,
        })
      ).statusCode,
    ).toBe(413);
  });
  it("uses allowlisted CORS without credentials and security headers", async () => {
    const f = fixture();
    const response = await f.app.inject({
      url: "/api/health",
      headers: { origin: "https://portal.test" },
    });
    expect(response.headers["access-control-allow-origin"]).toBe("https://portal.test");
    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(
      (await f.app.inject({ url: "/api/health", headers: { origin: "https://evil.test" } }))
        .headers["access-control-allow-origin"],
    ).toBeUndefined();
    const preflight = await f.app.inject({
      method: "OPTIONS",
      url: "/api/holidays",
      headers: {
        origin: "https://portal.test",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type",
      },
    });
    expect(preflight.statusCode).toBe(204);
  });
  it.each([
    ["P2025", 404],
    ["P2002", 409],
    ["P2024", 503],
  ] as const)("preserves Prisma %s mapping to %s", async (code, status) => {
    const f = fixture();
    f.repository.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("failure", {
        code,
        clientVersion: "7.10.0",
        meta: { target: ["date"] },
      }),
    );
    const response = await f.app.inject({
      method: "DELETE",
      url: "/api/holidays/id",
      headers: { authorization: `Bearer ${f.token()}` },
    });
    expect(response.statusCode).toBe(status);
  });
  it("audits unexpected error with actor/request metadata and keeps original error", async () => {
    const f = fixture();
    const error = new Error("provider unavailable");
    f.provider.list.mockRejectedValue(error);
    const response = await f.app.inject({
      method: "POST",
      url: "/api/holidays/sync",
      payload: { year: 2026 },
      headers: { authorization: `Bearer ${f.token()}` },
    });
    expect(response.statusCode).toBe(500);
    expect(f.deps.auditError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        user: expect.objectContaining({ username: "supervisor" }),
        path: "/api/holidays/sync",
        body: { year: 2026 },
      }),
      "SYSTEM_ERROR",
    );
    expect(f.emit).not.toHaveBeenCalled();
  });
  it("enumerates five actual holiday routes and validates every mutation", async () => {
    const f = fixture();
    await f.app.ready();
    const routes = f.app.routeManifest.filter((route) => route.url.startsWith("/api/holidays"));
    expect(routes).toHaveLength(5);
    expect(routes.every((route) => route.authenticated)).toBe(true);
    expect(routes.filter((route) => route.method !== "GET").every((route) => route.validated)).toBe(
      true,
    );
  });
  it("returns consistent not-found payload and closes resources once", async () => {
    const f = fixture();
    const response = await f.app.inject({ url: "/missing?secret=redacted" });
    expect(response.statusCode).toBe(404);
    expect(response.json().message).toBe("Ruta no encontrada: GET /missing");
    await f.app.close();
    await f.app.close();
    expect(f.deps.close).toHaveBeenCalledTimes(1);
  });
});

it("employees enforce simple/bulk body limits before effects", async () => {
  const f = fixture();
  const headers = { authorization: `Bearer ${f.token()}` };
  const large = {
    id: "EMP-big",
    name: "x".repeat(1024 * 1024),
    rut: "12345678-9",
    position: "Operator",
    area: "Ops",
    workdayType: "Normal",
  };
  vi.mocked(f.deps.employees.bulk).mockResolvedValue({ success: true, count: 1 });
  expect(
    (await f.app.inject({ method: "POST", url: "/api/employees", headers, payload: large }))
      .statusCode,
  ).toBe(413);
  expect(f.deps.employees.create).not.toHaveBeenCalled();
  expect(
    (await f.app.inject({ method: "POST", url: "/api/employees/bulk", headers, payload: [large] }))
      .statusCode,
  ).toBe(200);
  expect(f.deps.employees.bulk).toHaveBeenCalledTimes(1);
  vi.mocked(f.deps.employees.bulk).mockClear();
  expect(
    (
      await f.app.inject({
        method: "POST",
        url: "/api/employees/bulk",
        headers,
        payload: [{ ...large, name: "x".repeat(10 * 1024 * 1024) }],
      })
    ).statusCode,
  ).toBe(413);
  expect(f.deps.employees.bulk).not.toHaveBeenCalled();
});
it("employees Excel handles pre-stream failure without hanging the request", async () => {
  const f = fixture();
  vi.mocked(f.deps.employees.exportExcel).mockRejectedValue(new Error("export unavailable"));
  const response = await f.app.inject({
    url: "/api/employees/export",
    headers: { authorization: `Bearer ${f.token()}` },
  });
  expect(response.statusCode).toBe(500);
  expect(response.body).toContain("Error al exportar empleados");
});

it("employees Excel preserves an error response already ended by its exporter", async () => {
  const f = fixture();
  vi.mocked(f.deps.employees.exportExcel).mockImplementation(async (output) => {
    output.status(500).json({ message: "Error al exportar empleados" });
    throw new Error("export failed after ending error response");
  });
  const response = await f.app.inject({
    url: "/api/employees/export",
    headers: { authorization: `Bearer ${f.token()}` },
  });
  expect(response.statusCode).toBe(500);
  expect(response.body).toBe(JSON.stringify({ message: "Error al exportar empleados" }));
});

it.each([
  {
    single: "/api/records",
    bulk: "/api/records/bulk",
    key: "records" as const,
    method: "bulk" as const,
    status: 200,
    body: { employeeId: "e", date: "2026-10-06" },
  },
  {
    single: "/api/shifts/patterns",
    bulk: "/api/shifts/patterns/bulk",
    key: "shifts" as const,
    method: "bulkPatterns" as const,
    status: 201,
    body: {
      name: "Pattern",
      cycleLengthDays: 7,
      startDayOfWeek: 0,
      dailySchedules: [],
      color: "red",
      maxHoursPattern: 40,
    },
  },
  {
    single: "/api/shifts/assignments",
    bulk: "/api/shifts/assignments/bulk",
    key: "shifts" as const,
    method: "bulkAssignments" as const,
    status: 201,
    body: { employeeId: "e", shiftPatternId: "p", startDate: "2026-10-06" },
  },
])(
  "$bulk enforces 1/10 MiB limits before invoking application",
  async ({ single, bulk, key, method, status, body }) => {
    const f = fixture();
    const headers = { authorization: `Bearer ${f.token("admin", "Super_Administrador")}` };
    const effect =
      key === "records"
        ? f.deps.records.bulk
        : method === "bulkPatterns"
          ? f.deps.shifts.bulkPatterns
          : f.deps.shifts.bulkAssignments;
    vi.mocked(effect).mockResolvedValue({ count: 1 });
    const large = { ...body, extra: "x".repeat(1024 * 1024) };
    expect(
      (await f.app.inject({ method: "POST", url: single, headers, payload: large })).statusCode,
    ).toBe(413);
    expect(effect).not.toHaveBeenCalled();
    expect(
      (await f.app.inject({ method: "POST", url: bulk, headers, payload: [large] })).statusCode,
    ).toBe(status);
    expect(effect).toHaveBeenCalledTimes(1);
    vi.mocked(effect).mockClear();
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: bulk,
          headers,
          payload: [{ ...large, extra: "x".repeat(10 * 1024 * 1024) }],
        })
      ).statusCode,
    ).toBe(413);
    expect(effect).not.toHaveBeenCalled();
  },
);

it.each([
  "/api/admin/reset-password",
  "/api/maintenance/seed/phase1",
  "/api/leaves",
  "/api/corrections",
  "/api/kpis/summary",
  "/api/kpis/detailed-report",
  "/api/kpis/operational",
  "/api/email/verify",
  "/api/email/config",
  "/api/email/rules",
  "/api/email/send-test",
  "/api/scheduled-reports",
  "/api/meters/bulk",
  "/api/notes",
  "/api/configs/custom",
])("%s enforces 1 MiB before effects", async (url) => {
  const f = fixture();
  const response = await f.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${f.token("admin", "Super_Administrador")}` },
    payload: { extra: "x".repeat(1024 * 1024) },
  });
  expect(response.statusCode).toBe(413);
  expect(f.deps.leaves.upsert).not.toHaveBeenCalled();
  expect(f.deps.corrections.create).not.toHaveBeenCalled();
  expect(f.deps.kpis.summary).not.toHaveBeenCalled();
  expect(f.deps.kpis.detailed).not.toHaveBeenCalled();
  expect(f.deps.emailReports.verify).not.toHaveBeenCalled();
  expect(f.deps.emailReports.saveConfig).not.toHaveBeenCalled();
  expect(f.deps.emailReports.saveRules).not.toHaveBeenCalled();
  expect(f.deps.emailReports.send).not.toHaveBeenCalled();
  expect(f.deps.emailReports.create).not.toHaveBeenCalled();
});

it("shift reports accept pedestrian entries without plates and require plates for vehicles", async () => {
  const f = fixture();
  const headers = { authorization: `Bearer ${f.token("supervisor", "Administrador")}` };
  const report = (arrivalMode: "pedestrian" | "vehicle", licensePlate: string) => ({
    id: "isolated-shift",
    date: "2026-10-10",
    folio: "001",
    shiftName: "Day",
    responsibleUser: "Operator",
    startTime: "2026-10-10T12:00:00.000Z",
    status: "open",
    logEntries: [],
    supplierEntries: [
      {
        id: `entry-${arrivalMode}`,
        time: "10:00",
        entryType: arrivalMode === "vehicle" ? "provider" : "visit",
        arrivalMode,
        licensePlate,
        driverName: "Test person",
        paxCount: 0,
        company: "Isolated test",
        reason: "Public route validation",
        timestamp: 1,
      },
    ],
  });

  const pedestrian = await f.app.inject({
    method: "POST",
    url: "/api/shift-reports",
    headers,
    payload: report("pedestrian", ""),
  });
  expect(pedestrian.statusCode).toBe(200);
  expect(f.deps.shiftReports.save).toHaveBeenCalledTimes(1);
  expect(f.deps.shiftReports.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      supplierEntries: [expect.objectContaining({ arrivalMode: "pedestrian", licensePlate: "" })],
    }),
    "supervisor",
  );

  const vehicle = await f.app.inject({
    method: "POST",
    url: "/api/shift-reports",
    headers,
    payload: report("vehicle", "AB-CD-12"),
  });
  expect(vehicle.statusCode).toBe(200);
  expect(f.deps.shiftReports.save).toHaveBeenCalledTimes(2);
  expect(f.deps.shiftReports.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      supplierEntries: [
        expect.objectContaining({ arrivalMode: "vehicle", licensePlate: "AB-CD-12" }),
      ],
    }),
    "supervisor",
  );

  const missingVehiclePlate = await f.app.inject({
    method: "POST",
    url: "/api/shift-reports",
    headers,
    payload: report("vehicle", ""),
  });
  expect(missingVehiclePlate.statusCode).toBe(400);
  expect(missingVehiclePlate.json()).toMatchObject({
    success: false,
    code: "VALIDATION_ERROR",
    message: "Error de validación",
    errors: [
      {
        field: "supplierEntries.0.licensePlate",
        message: "Too small: expected string to have >=1 characters",
      },
    ],
  });
  expect(f.deps.shiftReports.save).toHaveBeenCalledTimes(2);
});

it("shift reports reject oversized bodies and terminate unexpected pre-stream failure", async () => {
  const f = fixture();
  const headers = { authorization: `Bearer ${f.token("admin", "Super_Administrador")}` };
  expect(
    (
      await f.app.inject({
        method: "POST",
        url: "/api/shift-reports",
        headers,
        payload: { extra: "x".repeat(1024 * 1024) },
      })
    ).statusCode,
  ).toBe(413);
  expect(f.deps.shiftReports.save).not.toHaveBeenCalled();
  vi.mocked(f.deps.shiftReports.exportStream).mockRejectedValue(new Error("export unavailable"));
  const response = await f.app.inject({ url: "/api/shift-reports/export/missing", headers });
  expect(response.statusCode).toBe(500);
  expect(response.headers["content-type"]).toContain("application/json");
  expect(response.json().message).toBe("Error al exportar reporte de turno");
});

it("export IP budget is independent, shared across routes and checked before maintenance/auth", async () => {
  const f = fixture();
  const headers = { "x-forwarded-for": "192.0.2.200" };
  for (let i = 0; i < 10; i++)
    expect(
      (
        await f.app.inject({
          url: i % 2 ? "/api/export/calendar-pdf" : "/api/export/report-excel",
          headers,
        })
      ).statusCode,
    ).toBe(401);
  vi.mocked(f.deps.maintenance).mockReturnValue({ type: "restore" });
  const blocked = await f.app.inject({ url: "/api/export/report-pdf", headers });
  expect(blocked.statusCode).toBe(429);
  expect(blocked.json()).toEqual({
    message: "Límite de exportaciones alcanzado. Intenta en 15 minutos.",
  });
  expect(blocked.headers["ratelimit-policy"]).toBe("10;w=900");
  expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  expect((await f.app.inject({ url: "/api/notes", headers })).statusCode).toBe(503);
  expect(
    (
      await f.app.inject({
        url: "/api/export/report-pdf",
        headers: { "x-forwarded-for": "192.0.2.201" },
      })
    ).statusCode,
  ).toBe(503);
  expect(f.deps.importExport.pdf).not.toHaveBeenCalled();
});

it("admin and maintenance bypass the global limiter and maintenance gate but require auth", async () => {
  const f = fixture({ rateLimit: { max: 1, timeWindow: 900000 } });
  vi.mocked(f.deps.maintenance).mockReturnValue({ type: "restore" });
  const headers = { authorization: `Bearer ${f.token("admin", "Super_Administrador")}` };
  for (let i = 0; i < 3; i++) {
    expect((await f.app.inject({ url: "/api/admin/stats", headers })).statusCode).toBe(200);
    expect(
      (await f.app.inject({ url: "/api/maintenance/seed/phase2/status", headers })).statusCode,
    ).toBe(200);
  }
  expect((await f.app.inject({ url: "/api/admin/stats" })).statusCode).toBe(401);
  expect((await f.app.inject({ url: "/api/maintenance/seed/phase2/status" })).statusCode).toBe(401);
  expect((await f.app.inject({ url: "/api/notes", headers })).statusCode).toBe(503);
  expect((await f.app.inject({ url: "/api/notes", headers })).statusCode).toBe(429);
});
it("admin applies shared 1000/IP/15-minute budget before auth and leaves maintenance independent", async () => {
  const f = fixture({ rateLimit: { max: 1, timeWindow: 900000 } }),
    headers = { "x-forwarded-for": "192.0.2.191" };
  for (let i = 0; i < 1000; i++)
    expect(
      (await f.app.inject({ url: i % 2 ? "/api/admin/stats" : "/api/admin/backups", headers }))
        .statusCode,
    ).toBe(401);
  const response = await f.app.inject({ url: "/api/admin/stats", headers });
  expect(response.statusCode).toBe(429);
  expect(response.json()).toEqual({
    message: "Límite de operaciones admin alcanzado. Intenta en 15 minutos.",
  });
  expect(response.headers["ratelimit-policy"]).toBe("1000;w=900");
  expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
  expect(
    (await f.app.inject({ url: "/api/maintenance/seed/phase2/status", headers })).statusCode,
  ).toBe(401);
  expect(
    (await f.app.inject({ url: "/api/admin/stats", headers: { "x-forwarded-for": "192.0.2.192" } }))
      .statusCode,
  ).toBe(401);
});

it("accepts an explicitly JSON but empty DELETE body like Express without weakening required bodies", async () => {
  const { app, token } = fixture();
  const authorization = "Bearer " + token("admin", "Super_Administrador");
  const removed = await app.inject({
    method: "DELETE",
    url: "/api/users/a-user",
    headers: { authorization, "content-type": "application/json" },
  });
  expect(removed.statusCode).toBe(204);
  const missing = await app.inject({
    method: "POST",
    url: "/api/users",
    headers: { authorization, "content-type": "application/json" },
  });
  expect(missing.statusCode).toBe(400);
});

it("keeps prototype poisoning rejection in the shared JSON parser", async () => {
  const { app, token } = fixture();
  const response = await app.inject({
    method: "POST",
    url: "/api/users",
    headers: {
      authorization: "Bearer " + token("admin", "Super_Administrador"),
      "content-type": "application/json",
    },
    payload: '{"__proto__":{"isAdmin":true}}',
  });
  expect(response.statusCode).toBe(400);
  expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
});
it("applies the IP budget before distributed admission or authentication", async () => {
  const { app, deps } = fixture({ rateLimit: { max: 1, timeWindow: 900000 } });
  const admission = vi.fn(async () => async () => {});
  deps.enterWork = admission;
  expect((await app.inject({ url: "/api/holidays" })).statusCode).toBe(401);
  expect((await app.inject({ url: "/api/holidays" })).statusCode).toBe(429);
  expect(admission).toHaveBeenCalledOnce();
});
it("drains authentication already admitted when close starts and rejects later requests", async () => {
  const { app, deps } = fixture();
  let release!: () => void;
  let entered = false;
  deps.authenticate = async () => {
    entered = true;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { id: "owner", username: "owner", role: "Super_Administrador" };
  };
  const request = app.inject({
    url: "/api/holidays",
    headers: { authorization: "Bearer fixture" },
  });
  await vi.waitFor(() => expect(entered).toBe(true));
  let closed = false;
  const closing = app.close().then(() => {
    closed = true;
  });
  await Promise.resolve();
  expect(closed).toBe(false);
  release();
  expect((await request).statusCode).toBe(200);
  await closing;
});

describe("Anti-regression: PUT /api/users/:id permission rules", () => {
  it("rejects non-admin attempting to update another user", async () => {
    const { app, token } = fixture();
    const authorization = "Bearer " + token("regular", "Usuario");
    const response = await app.inject({
      method: "PUT",
      url: "/api/users/other-user",
      headers: { authorization, "content-type": "application/json" },
      payload: { password: "newPassword123" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      message: "Acceso denegado: Se requieren permisos de Super_Administrador",
    });
  });

  it("rejects non-admin attempting to update own fields other than password", async () => {
    const { app, token } = fixture();
    const authorization = "Bearer " + token("regular", "Usuario");
    const response = await app.inject({
      method: "PUT",
      url: "/api/users/regular",
      headers: { authorization, "content-type": "application/json" },
      payload: { role: "Super_Administrador" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      message: "Acceso denegado: Un usuario estándar solo puede actualizar su propia contraseña",
    });
  });

  it("allows non-admin updating own password", async () => {
    const { app, token, deps } = fixture();
    vi.mocked(deps.users.updateUser).mockResolvedValueOnce({
      id: "regular",
      username: "regular",
      role: "Usuario",
    });
    const authorization = "Bearer " + token("regular", "Usuario");
    const response = await app.inject({
      method: "PUT",
      url: "/api/users/regular",
      headers: { authorization, "content-type": "application/json" },
      payload: { password: "newSecurePassword123" },
    });
    expect(response.statusCode).toBe(200);
    expect(deps.users.updateUser).toHaveBeenCalledWith(
      "regular",
      { password: "newSecurePassword123" },
      "regular",
      expect.objectContaining({
        actorId: "regular",
        currentTokenHash: expect.any(String),
      }),
    );
  });

  it("allows admin updating user with arbitrary fields", async () => {
    const { app, token, deps } = fixture();
    vi.mocked(deps.users.updateUser).mockResolvedValueOnce({
      id: "regular",
      username: "regular",
      role: "Supervisor",
    });
    const authorization = "Bearer " + token("admin", "Super_Administrador");
    const response = await app.inject({
      method: "PUT",
      url: "/api/users/regular",
      headers: { authorization, "content-type": "application/json" },
      payload: { role: "Supervisor" },
    });
    expect(response.statusCode).toBe(200);
  });
});

describe("Anti-regression: PUT /api/employees/:id permission rules", () => {
  it("rejects unauthorized non-supervisor role", async () => {
    const { app, token } = fixture();
    const authorization = "Bearer " + token("regular", "Usuario");
    const response = await app.inject({
      method: "PUT",
      url: "/api/employees/EMP-1",
      headers: { authorization, "content-type": "application/json" },
      payload: { pin: "1234" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      message: "Acceso denegado: Se requieren permisos de Supervisor o superior",
    });
  });

  it("rejects Kiosk_Employee updating another employee", async () => {
    const { app, token } = fixture();
    const authorization = "Bearer " + token("kiosk-1", "Kiosk_Employee");
    const response = await app.inject({
      method: "PUT",
      url: "/api/employees/kiosk-2",
      headers: { authorization, "content-type": "application/json" },
      payload: { pin: "1234" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("allows Kiosk_Employee updating self but forces payload to pin only", async () => {
    const { app, token, deps } = fixture();
    vi.mocked(deps.employees.update).mockResolvedValueOnce({
      id: "kiosk-1",
      name: "Original Name",
      rut: "12345678-9",
    } as never);
    const authorization = "Bearer " + token("kiosk-1", "Kiosk_Employee");
    const response = await app.inject({
      method: "PUT",
      url: "/api/employees/kiosk-1",
      headers: { authorization, "content-type": "application/json" },
      payload: { pin: "1234", name: "Tampered Name" },
    });
    expect(response.statusCode).toBe(200);
    expect(deps.employees.update).toHaveBeenCalledWith("kiosk-1", { pin: "1234" }, "kiosk-1");
  });

  it("allows supervisor updating employee with full payload", async () => {
    const { app, token, deps } = fixture();
    vi.mocked(deps.employees.update).mockResolvedValueOnce({
      id: "EMP-1",
      name: "Updated Name",
      rut: "12345678-9",
    } as never);
    const authorization = "Bearer " + token("sup", "Supervisor");
    const response = await app.inject({
      method: "PUT",
      url: "/api/employees/EMP-1",
      headers: { authorization, "content-type": "application/json" },
      payload: { name: "Updated Name" },
    });
    expect(response.statusCode).toBe(200);
    expect(deps.employees.update).toHaveBeenCalledWith("EMP-1", { name: "Updated Name" }, "sup");
  });
});

describe("Anti-regression: query ?token= rejection", () => {
  it("rejects valid JWT supplied only via ?token= query parameter with 401", async () => {
    const { app, token, deps } = fixture();
    const jwtToken = token("sup", "Supervisor");
    const response = await app.inject({
      method: "GET",
      url: `/api/holidays?token=${encodeURIComponent(jwtToken)}`,
    });
    expect(response.statusCode).toBe(401);
    expect(deps.holidays.getHolidays).not.toHaveBeenCalled();
  });
});
