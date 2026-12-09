import { seedingJobService } from "../services/seedingJobService";
import prisma from "../services/db";
import { workCoordinator } from "../services/workCoordinator";
import { operationRuntime } from "../services/operationRuntime";
import { openSchedulerRuntime, stopScheduler } from "../services/schedulerService";
import { seedRuntime } from "../services/seedRuntime";
import { adminFlows } from "../services/adminFlows";
import { maintenanceFlows } from "../services/maintenanceFlows";
import { auditFlows } from "../services/auditFlows";
import { importExportFlows } from "../services/importExportFlows";
import { meterFlows } from "../services/meterFlows";
import { noteFlows } from "../services/noteFlows";
import { configFlows } from "../services/configFlows";
import { companyPolicyStorage } from "../services/companyPolicyStorage";
import { brandLogoStorage } from "../services/brandLogoStorage";
import { emailReportFlows } from "../services/emailReportFlows";
import { kpiFlows } from "../services/kpiFlows";
import { shiftReportFlows } from "../services/shiftReportFlows";
import { leaveFlows } from "../services/leaveFlows";
import { correctionFlows } from "../services/correctionFlows";
import { shiftFlows } from "../services/shiftFlows";
import { recordFlows } from "../services/recordFlows";
import { employeeFlows } from "../services/employeeFlows";
import { userService } from "../services/UserService";
import { authFlows } from "../services/authFlows";
import { inspectLoginFailures } from "../services/loginFailures";
import { buildFastifyApp, type FastifyConfig } from "../platform/fastify/app";
import { authenticateAccessToken } from "../services/authentication";
import { holidayService } from "../services/HolidayService";
import { HealthService } from "../services/HealthService";
import { systemOperationService } from "../services/systemOperationService";
import { auditService } from "../services/auditService";
import { closeDatabase } from "../services/db";
import { AppError } from "../utils/AppError";
import { createDbPermissionResolver } from "../services/permissions/dbResolver";
import { getAllowedOrigins } from "../utils/corsPolicy";

export function createFastifyRuntime(config?: FastifyConfig) {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET es obligatorio para iniciar Fastify");
  workCoordinator.openRuntime();
  seedingJobService.openRuntime();
  operationRuntime.openRuntime();
  seedRuntime.openRuntime();
  openSchedulerRuntime();
  let exports: Promise<typeof import("../services/export/StreamExportService")> | undefined;
  const loadExports = () => (exports ??= import("../services/export/StreamExportService"));
  const app = buildFastifyApp(
    {
      enterWork: async (path) => {
        // Health is read-only database/OS probing and keeps its maintenance exemption.
        if (path === "/api/health" || path === "/api/health/ready" || !path.startsWith("/api/"))
          return async () => {};
        try {
          const lease = await workCoordinator.enter(`HTTP:${path}`);
          return () => lease.release();
        } catch (error) {
          if (
            error instanceof AppError &&
            error.code === "MAINTENANCE_MODE" &&
            (path.startsWith("/api/admin/") || path.startsWith("/api/maintenance/"))
          )
            throw new AppError(error.message, 409, "CONFLICT");
          throw error;
        }
      },
      closeAdmission: () => {
        operationRuntime.closeAdmission();
        workCoordinator.closeAdmission();
      },
      authenticate: authenticateAccessToken,
      // Matriz RBAC: código por defecto; BD solo con PERMISSIONS_SOURCE=db (spec 124).
      ...(process.env.PERMISSIONS_SOURCE === "db"
        ? { permissionResolver: createDbPermissionResolver() }
        : {}),
      // better-auth handler inyectado (strangler fig): solo existe con flag true.
      // Se construye de forma lazy dentro del handler para no exigir
      // BETTER_AUTH_* al arrancar en modo legacy.
      ...(process.env.BETTER_AUTH_ENABLED === "true"
        ? {
            betterAuthHandler: async (req, reply) => {
              const { createAuth } = await import("../modules/auth");
              const auth = createAuth(prisma as unknown as Parameters<typeof createAuth>[0]);
              const headers = new Headers();
              for (const [k, v] of Object.entries(req.headers)) {
                if (typeof v === "string") headers.set(k, v);
                else if (Array.isArray(v)) headers.set(k, v.join(", "));
              }
              const url = `http://${req.headers.host}${req.url}`;
              const body =
                req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS"
                  ? undefined
                  : JSON.stringify(req.body ?? {});
              const res = await auth.handler(
                new Request(url, { method: req.method, headers, body }),
              );
              res.headers.forEach((v, k) => reply.header(k, v));
              reply.code(res.status);
              return reply.send(Buffer.from(await res.arrayBuffer()));
            },
          }
        : {}),
      holidays: holidayService,
      users: userService,
      admin: adminFlows,
      maintenanceFlows,
      kpis: kpiFlows,
      emailReports: emailReportFlows,
      importExport: {
        ...importExportFlows,
        excel: async (sink, filters) => {
          await loadExports();
          await importExportFlows.excel(sink, filters);
        },
      },
      meters: meterFlows,
      audit: {
        ...auditFlows,
        exportStream: async (sink, filters) => {
          await loadExports();
          await auditFlows.exportStream(sink, filters);
        },
      },
      notes: noteFlows,
      configs: {
        ...configFlows,
        storePolicy: (stream, name, mime) => companyPolicyStorage.store(stream, name, mime),
        removeUploaded: (filename) => companyPolicyStorage.remove(filename),
        storeLogo: (stream, name, mime) => brandLogoStorage.store(stream, name, mime),
        removeUploadedLogo: (filename) => brandLogoStorage.remove(filename),
      },
      shiftReports: {
        ...shiftReportFlows,
        exportStream: async (stream, id) => {
          const { streamExportService } = await loadExports();
          await streamExportService.streamShiftReportToExcel(stream, id);
        },
      },
      shifts: shiftFlows,
      leaves: leaveFlows,
      corrections: correctionFlows,
      records: {
        ...recordFlows,
        indicators: async (ids) => {
          const { getRecordIndicators } = await import("../services/recordIndicatorsService");
          return getRecordIndicators(ids);
        },
        exportView: (filters) => TimeRecordService.listRecordsForViewExport(filters),
        exportViewFile: async (format, rows) => {
          const { exportRecordsView } = await import("../services/export/exportRecordsView");
          return exportRecordsView(format, rows);
        },
        exportStream: async (format, stream, filters) => {
          const { streamExportService } = await loadExports();
          if (format === "csv") return streamExportService.streamToCSV(stream, filters);
          if (format === "xml") return streamExportService.streamToXML(stream, filters);
          return streamExportService.streamToExcel(stream, filters);
        },
      },
      employees: {
        ...employeeFlows,
        exportExcel: async (stream, filters) => {
          const { streamExportService } = await loadExports();
          await streamExportService.streamEmployeesToExcel(stream, filters);
        },
      },
      auth: { flows: authFlows, inspectFailures: inspectLoginFailures },
      health: HealthService,
      maintenance: () =>
        systemOperationService.isMaintenanceModeActive()
          ? systemOperationService.getSnapshot()
          : null,
      auditError: (error, request, category) => auditService.logError(error, request, category),
      close: async () => {
        await operationRuntime.drain();
        await stopScheduler();
        await seedRuntime.drain();
        await seedingJobService.shutdown();
        await workCoordinator.drain();
        try {
          if (exports) await (await exports).streamExportService.close();
        } finally {
          await closeDatabase();
        }
      },
    },
    config ?? {
      allowedOrigins: getAllowedOrigins(),
      trustProxy: 1,
      rateLimit: { max: 5000, timeWindow: 15 * 60 * 1000 },
      development: process.env.NODE_ENV === "development",
    },
  );
  app.addHook("preClose", async () => {
    operationRuntime.closeAdmission();
    await operationRuntime.drain();
  });
  return app;
}
import { TimeRecordService } from "../services/TimeRecordService";
