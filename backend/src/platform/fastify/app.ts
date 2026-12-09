import { HttpWork } from "./work";
import { adminPlugin, type AdminFlows } from "../../modules/admin";
import { maintenancePlugin, type MaintenanceFlows } from "../../modules/maintenance";
import { auditPlugin, type AuditFlows } from "../../modules/audit";
import type { ExcelHttpStream } from "../../utils/httpStream";
import { importExportPlugin, type ImportExportHttpService } from "../../modules/importExport";
import { metersPlugin, type MeterFlows } from "../../modules/meters";
import { notesPlugin, type NoteFlows } from "../../modules/notes";
import { configsPlugin, type ConfigHttpService } from "../../modules/configs";
import { emailReportsPlugin, type EmailReportFlows } from "../../modules/emailReports";
import { kpisPlugin, type KpiFlows } from "../../modules/kpis";
import type {} from "./types";
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import compress from "@fastify/compress";
import rateLimit from "@fastify/rate-limit";
import type { AuthUser, AuthFlows } from "../../modules/auth";
import { resolveAccessToken, authPlugin } from "../../modules/auth";
import { holidayPlugin, type HolidayHttpService } from "../../modules/holidays";
import { usersPlugin, type UserFlows } from "../../modules/users";
import { shiftReportsPlugin, type ShiftReportsHttpService } from "../../modules/shiftReports";
import { leavesPlugin, type LeaveFlows } from "../../modules/leaves";
import { correctionsPlugin, type CorrectionFlows } from "../../modules/corrections";
import { shiftsPlugin, type ShiftFlows } from "../../modules/shifts";
import { recordsPlugin, type RecordsHttpService } from "../../modules/records";
import { employeesPlugin, type EmployeesHttpService } from "../../modules/employees";
import { requestContext } from "../../utils/context";
import { AppError } from "../../utils/AppError";
import { errorCategory, mapHttpError, shouldAuditError } from "../../utils/httpError";
import { isOriginAllowed } from "../../utils/corsPolicy";
import { assertMigratedRouteContracts } from "./routeContracts";
import { permissionUsageTracker } from "../../services/permissions/permissionUsageTracker";
import type { PermissionResolver } from "./permissions/resolver";
import { codePermissionResolver } from "./permissions/resolver";
import {
  getHookNote,
  getHookPermissions,
  recordPermissionRoute,
  resetPermissionRouteIndex,
} from "./permissions/routeIndex";
import { isRequestValidator } from "./validation";

export interface RouteEntry {
  method: string;
  url: string;
  authenticated: boolean;
  validated: boolean;
}
export interface FastifyDependencies {
  enterWork?(path: string): Promise<() => Promise<void>>;
  closeAdmission?(): void;
  authenticate(
    token: string | undefined,
    requestPath?: string,
    requestMethod?: string,
  ): Promise<AuthUser>;
  /** Fuente de permisos efectivos; default: catálogo en código (spec 124). */
  permissionResolver?: PermissionResolver;
  betterAuthHandler?: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  holidays: HolidayHttpService;
  users: UserFlows;
  records: RecordsHttpService;
  shifts: ShiftFlows;
  leaves: LeaveFlows;
  kpis: KpiFlows;
  emailReports: EmailReportFlows;
  configs: ConfigHttpService;
  admin: AdminFlows;
  maintenanceFlows: MaintenanceFlows;
  audit: AuditFlows<ExcelHttpStream>;
  notes: NoteFlows;
  meters: MeterFlows;
  importExport: ImportExportHttpService;
  shiftReports: ShiftReportsHttpService;
  corrections: CorrectionFlows;
  employees: EmployeesHttpService;
  auth: {
    flows: AuthFlows;
    inspectFailures(
      ip: string,
      body: unknown,
    ): Promise<{ retryAfter: number; message: string } | null>;
  };
  health: {
    checkDbReady(): Promise<boolean>;
    getReadiness(): {
      status: "ready";
      healthStatus: "healthy" | "degraded";
      instanceId: string;
    };
    getPublicHealth?(): Promise<{ database: { status: string } }>;
    getDetailedHealth(): Promise<{ database: { status: string } }>;
  };
  maintenance(): { type: string } | null;
  auditError(
    error: unknown,
    request: {
      path: string;
      method: string;
      user?: AuthUser;
      ip: string;
      query: unknown;
      body: unknown;
    },
    category: string,
  ): Promise<void>;
  close(): Promise<void>;
}
export interface FastifyConfig {
  allowedOrigins: string[];
  trustProxy: number;
  rateLimit: { max: number; timeWindow: number };
  development?: boolean;
  logger?: boolean;
}

/** Builds only HTTP. No listeners, schedulers or database pools are started here. */
export function buildFastifyApp(
  deps: FastifyDependencies,
  config: FastifyConfig,
): FastifyInstance & { routeManifest: RouteEntry[] } {
  const permissionResolver = deps.permissionResolver ?? codePermissionResolver;
  const withPermissions = async (user: AuthUser): Promise<AuthUser> =>
    user.permissions
      ? user
      : { ...user, permissions: [...(await permissionResolver.resolve(user))] };
  const app = Fastify({
    logger:
      config.logger === false
        ? false
        : {
            serializers: {
              req: (request: { method: string; url: string }) => ({
                method: request.method,
                url: request.url.split("?")[0],
              }),
            },
            redact: ["req.headers.authorization"],
          },
    trustProxy: (_address, hop) => hop < config.trustProxy,
    bodyLimit: 1024 * 1024,
    exposeHeadRoutes: false,
    routerOptions: { ignoreTrailingSlash: true },
  });
  // Empty JSON bodies stay undefined; required-body validation belongs to the route.
  const jsonParser = app.getDefaultJsonParser("error", "error");
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
    const json = typeof body === "string" ? body : body.toString("utf8");
    if (json.length === 0) return done(null, undefined);
    jsonParser(request, json, done);
  });
  const work = new HttpWork();
  const manifest: RouteEntry[] = [];
  // El índice de rutas RBAC (spec 125) refleja la última app construida.
  resetPermissionRouteIndex();
  const result = Object.assign(app, { routeManifest: manifest });
  app.decorateRequest("user", undefined);
  app.addHook("onRoute", (route) => {
    const requestHooks = Array.isArray(route.onRequest)
      ? route.onRequest
      : route.onRequest
        ? [route.onRequest]
        : [];
    route.onRequest = [
      async (request) => {
        await work.attach(
          request,
          () => deps.enterWork?.(request.url.split("?")[0]) ?? Promise.resolve(async () => {}),
        );
      },
      ...requestHooks,
    ];
    const handler = route.handler;
    route.handler = function (request, reply) {
      return work.run(request, async () => {
        try {
          return await handler.call(this, request, reply);
        } catch (error) {
          // Once transport ownership ended, retain error auditing in this frame.
          if (reply.sent) await auditFailure(error, request);
          throw error;
        }
      });
    };
    const hooks = Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler];
    const permissions = [...new Set(requestHooks.flatMap((hook) => getHookPermissions(hook)))];
    const note = requestHooks.map((hook) => getHookNote(hook)).find((value) => value !== undefined);
    for (const method of Array.isArray(route.method) ? route.method : [route.method]) {
      manifest.push({
        method,
        url: route.url,
        authenticated: route.config?.requiresAuth === true,
        validated: hooks.some(isRequestValidator),
      });
      recordPermissionRoute({
        method,
        url: route.url,
        authenticated: route.config?.requiresAuth === true,
        permissions,
        ...(note ? { note } : {}),
      });
    }
  });
  // Callback continuation is created inside ALS so every downstream await shares this request's store.
  app.addHook("onRequest", (_request, _reply, done) => requestContext.run({}, done));
  app.addHook("onRequest", async (request, reply) => {
    // Raw response close also covers a disconnected client before onResponse.
    reply.raw.once("close", () => {
      void work.end(request).catch((err: unknown) => app.log.error({ err }, "Work release failed"));
    });
    await work.enter(request, async () => async () => {});
  });
  app.addHook("onResponse", async (request) => {
    await work.end(request);
  });
  app.addHook("onRequestAbort", async (request) => {
    await work.end(request);
  });
  app.addHook("preClose", async () => {
    work.closeAdmission();
    deps.closeAdmission?.();
    await work.drain();
  });
  const auditFailure = async (error: unknown, request: FastifyRequest) => {
    if (
      shouldAuditError(error) &&
      work.admitted(request) &&
      request.url.split("?")[0].startsWith("/api/") &&
      !request.url.startsWith("/api/health") &&
      !(error instanceof AppError && ["MAINTENANCE_MODE", "RUNTIME_CLOSING"].includes(error.code))
    ) {
      await deps
        .auditError(
          error,
          {
            path: request.url.split("?")[0],
            method: request.method,
            user: request.user,
            ip: request.ip,
            query: request.query,
            body: request.body,
          },
          errorCategory(error),
        )
        .catch((err: unknown) => app.log.error({ err }, "Error audit failed"));
    }
  };
  app.setErrorHandler(async (error, request, reply) => {
    const response = mapHttpError(error, config.development);
    const category = errorCategory(error);
    app.log.error(
      { code: response.body.code, category, requestId: request.id },
      "HTTP request failed",
    );
    if (work.has(request))
      await work
        .run(request, () => auditFailure(error, request))
        .catch((err: unknown) => app.log.error({ err }, "Error handling failed"));
    if (response.headers) reply.headers(response.headers);
    return reply.code(response.statusCode).send(response.body);
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      success: false,
      code: "NOT_FOUND",
      message: `Ruta no encontrada: ${request.method} ${request.url.split("?")[0]}`,
    }),
  );
  app.addHook("onClose", () => deps.close());
  // Analítica de uso de permisos (spec 128, ADR-0037): flush periódico en
  // segundo plano (`unref`, no retiene el proceso) y volcado final al cerrar.
  permissionUsageTracker.start();
  app.addHook("onClose", () => permissionUsageTracker.stop());
  app.register(helmet);
  app.register(cors, {
    origin: (origin, callback) => callback(null, isOriginAllowed(origin, config.allowedOrigins)),
    credentials: false,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });
  app.register(compress);
  app.get("/api/health", async (request, reply) => {
    const start = Date.now();
    let isAdmin = false;
    const token = resolveAccessToken(request.headers.authorization);
    if (token) {
      try {
        const user = await deps.authenticate(token, request.url, request.method);
        isAdmin = user.role === "Super_Administrador";
      } catch {
        // Public health falls back to minimal payload when token is invalid or expired.
      }
    }
    const data =
      isAdmin || !deps.health.getPublicHealth
        ? await deps.health.getDetailedHealth()
        : await deps.health.getPublicHealth();
    const failure = data.database.status !== "OK";
    return reply
      .code(failure ? 503 : 200)
      .send({ success: !failure, data: { ...data, responseTime: Date.now() - start } });
  });
  app.get("/api/health/ready", async () => {
    try {
      await deps.health.checkDbReady();
    } catch {
      throw new AppError("Database unreachable", 503, "NOT_READY");
    }
    return deps.health.getReadiness();
  });
  // better-auth handler: solo activo con BETTER_AUTH_ENABLED=true (strangler fig).
  // Dormido por defecto para no romper el contrato legacy /api/auth/*.
  // El handler se inyecta desde el runtime (que sí puede importar services/db);
  // nunca se importa db desde platform/fastify para respetar tsconfig.modules estricto.
  if (process.env.BETTER_AUTH_ENABLED === "true" && deps.betterAuthHandler) {
    app.all("/api/auth/*", async (req, reply) => deps.betterAuthHandler!(req, reply));
  }
  app.register(async (protectedApp) => {
    await protectedApp.register(rateLimit, {
      ...config.rateLimit,
      global: false,
      errorResponseBuilder: (_request, context) =>
        new AppError(
          "Demasiadas peticiones. Intenta más tarde.",
          context.statusCode,
          "RATE_LIMITED",
        ),
    });
    const globalRateLimit = protectedApp.rateLimit();
    protectedApp.addHook("onRequest", async function (request, reply) {
      const path = request.url.split("?")[0];
      if (path.startsWith("/api/maintenance") || path.startsWith("/api/admin")) return;
      await globalRateLimit.call(this, request, reply);
    });
    const adminLimit = protectedApp.createRateLimit({ max: 1000, timeWindow: 15 * 60 * 1000 });
    protectedApp.addHook("onRequest", async (request, reply) => {
      const path = request.url.split("?")[0];
      if (path !== "/api/admin" && !path.startsWith("/api/admin/")) return;
      const limit = await adminLimit(request);
      if (limit.isAllowed === false) {
        reply.header("RateLimit-Policy", "1000;w=900");
        reply.header(
          "RateLimit",
          `limit=1000, remaining=${limit.remaining}, reset=${limit.ttlInSeconds}`,
        );
        if (limit.isExceeded)
          return reply
            .header("Retry-After", String(limit.ttlInSeconds))
            .code(429)
            .send({ message: "Límite de operaciones admin alcanzado. Intenta en 15 minutos." });
      }
    });
    // Exports have a separate IP budget before maintenance/auth.
    const exportLimit = protectedApp.createRateLimit({ max: 10, timeWindow: 15 * 60 * 1000 });
    protectedApp.addHook("onRequest", async (request, reply) => {
      const path = request.url.split("?")[0];
      if (path !== "/api/export" && !path.startsWith("/api/export/")) return;
      const limit = await exportLimit(request);
      if (limit.isAllowed === false) {
        reply.header("RateLimit-Policy", "10;w=900");
        reply.header(
          "RateLimit",
          `limit=10, remaining=${limit.remaining}, reset=${limit.ttlInSeconds}`,
        );
        if (limit.isExceeded)
          return reply
            .header("Retry-After", String(limit.ttlInSeconds))
            .code(429)
            .send({ message: "Límite de exportaciones alcanzado. Intenta en 15 minutos." });
      }
    });
    protectedApp.addHook("onRequest", async (request) => {
      const path = request.url.split("?")[0];
      if (path.startsWith("/api/maintenance") || path.startsWith("/api/admin")) return;
      const operation = deps.maintenance();
      if (operation)
        throw new AppError(
          `Sistema temporalmente en mantenimiento por ${operation.type || "operacion critica"}. Intenta nuevamente en unos minutos.`,
          503,
          "MAINTENANCE_MODE",
        );
    });
    const authenticate: import("fastify").onRequestHookHandler = async (request) => {
      await work.attach(
        request,
        () => deps.enterWork?.(request.url.split("?")[0]) ?? Promise.resolve(async () => {}),
      );
      const user = await withPermissions(
        await work.run(request, () =>
          deps.authenticate(
            resolveAccessToken(request.headers.authorization),
            request.url,
            request.method,
          ),
        ),
      );
      request.user = user;
      const context = requestContext.getStore();
      if (!context) throw new Error("Missing request audit context");
      context.username = user.username;
    };
    protectedApp.register(holidayPlugin, { service: deps.holidays, authenticate });
    protectedApp.register(importExportPlugin, {
      service: deps.importExport,
      authenticate,
      auditStreamError: auditFailure,
    });
    protectedApp.register(metersPlugin, { service: deps.meters, authenticate });
    protectedApp.register(adminPlugin, { service: deps.admin, authenticate });
    protectedApp.register(maintenancePlugin, { service: deps.maintenanceFlows, authenticate });
    protectedApp.register(auditPlugin, {
      service: deps.audit,
      authenticate,
      auditStreamError: auditFailure,
    });
    protectedApp.register(notesPlugin, { service: deps.notes, authenticate });
    protectedApp.register(configsPlugin, { service: deps.configs, authenticate });
    protectedApp.register(emailReportsPlugin, { service: deps.emailReports, authenticate });
    protectedApp.register(kpisPlugin, { service: deps.kpis, authenticate });
    protectedApp.register(shiftReportsPlugin, { service: deps.shiftReports, authenticate });
    protectedApp.register(leavesPlugin, { service: deps.leaves, authenticate });
    protectedApp.register(correctionsPlugin, { service: deps.corrections, authenticate });
    protectedApp.register(shiftsPlugin, { service: deps.shifts, authenticate });
    protectedApp.register(recordsPlugin, { service: deps.records, authenticate });
    protectedApp.register(employeesPlugin, { service: deps.employees, authenticate });
    protectedApp.register(usersPlugin, { service: deps.users, authenticate });
    protectedApp.register(authPlugin, { ...deps.auth, authenticate });
  });
  app.addHook("onReady", async () => assertMigratedRouteContracts(manifest));
  return result;
}
