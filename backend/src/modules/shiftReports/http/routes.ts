import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { ShiftReportQuerySchema, ShiftReportSchema } from "../../../models/schemas/report.schemas";
import { validateRequest } from "../../../platform/fastify/validation";
import { sendHttpStream } from "../../../platform/fastify/stream";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import type { ExcelHttpStream } from "../../../utils/httpStream";
import type { ShiftReportFlows } from "../application/flows";
import type { ShiftReportInput, ShiftReportQuery } from "../application/contracts";
export interface ShiftReportsHttpService extends ShiftReportFlows {
  exportStream(stream: ExcelHttpStream, id: string): Promise<void>;
}
export const shiftReportsPlugin: FastifyPluginAsync<{
  service: ShiftReportsHttpService;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const route = (permission: PermissionKey) => ({
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  const protectedRoute = route("shiftReports.read");
  const writeRoute = route("shiftReports.write");
  app.get<{ Querystring: ShiftReportQuery }>(
    "/api/shift-reports",
    { ...protectedRoute, preHandler: validateRequest("query", ShiftReportQuerySchema) },
    (req) => options.service.list(req.query),
  );
  app.post<{ Body: ShiftReportInput }>(
    "/api/shift-reports",
    { ...writeRoute, preHandler: validateRequest("body", ShiftReportSchema) },
    (req) => options.service.save(req.body, req.user?.username || "SYSTEM"),
  );
  app.post<{
    Params: { id: string };
    Body: { recordId: string; annotation: string; time: string };
  }>(
    "/api/shift-reports/:id/attendance-novelties",
    {
      ...writeRoute,
      preHandler: [
        validateRequest("params", z.object({ id: z.string().min(1) })),
        validateRequest(
          "body",
          z
            .object({
              recordId: z.string().min(1),
              annotation: z.string().trim().min(1).max(5000),
              time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            })
            .strict(),
        ),
      ],
    },
    (req) =>
      options.service.addAttendanceNovelty(req.params.id, req.body, req.user?.username || "SYSTEM"),
  );
  app.patch<{ Params: { id: string }; Body: Partial<ShiftReportInput> }>(
    "/api/shift-reports/:id",
    {
      ...writeRoute,
      preHandler: [
        validateRequest("params", z.object({ id: z.string() })),
        validateRequest("body", ShiftReportSchema.partial()),
      ],
    },
    (req) => options.service.update(req.params.id, req.body, req.user?.username || "SYSTEM"),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/shift-reports/:id",
    { ...writeRoute, preHandler: validateRequest("params", z.object({ id: z.string() })) },
    async (req, reply) => {
      await options.service.delete(req.params.id, req.user?.username || "SYSTEM");
      return reply.code(204).send();
    },
  );
  app.get<{ Params: { id: string } }>(
    "/api/shift-reports/export/:id",
    { ...protectedRoute, preHandler: validateRequest("params", z.object({ id: z.string() })) },
    (req, reply) =>
      sendHttpStream(
        reply,
        {},
        (sink) => options.service.exportStream(sink, req.params.id),
        "Error al exportar reporte de turno",
      ),
  );
};
