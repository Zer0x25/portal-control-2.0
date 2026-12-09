import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import { validateRequest } from "../../../platform/fastify/validation";
import { sendProgressStream } from "../../../platform/fastify/progressStream";
import {
  SeedOptionsSchema,
  SeedPhase2StartSchema,
  SeedPhase2JobSchema,
} from "../../../models/schemas/core.schemas";
import type { MaintenanceFlows } from "../application/flows";
import type { SeedOptions, Phase2Options } from "../application/contracts";
export const maintenancePlugin: FastifyPluginAsync<{
  service: MaintenanceFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const withPermission = (permission: PermissionKey) => ({
    compress: false as const,
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  const body = (schema: z.ZodType, permission: PermissionKey = "maintenance.seed") => ({
    ...withPermission(permission),
    preHandler: validateRequest("body", schema),
  });
  const query = {
    ...withPermission("maintenance.seed"),
    preHandler: validateRequest("query", z.unknown()),
  };
  app.delete(
    "/api/maintenance/clear-database",
    body(z.unknown(), "maintenance.clearDatabase"),
    (req, reply) =>
      sendProgressStream(reply, (out) =>
        options.service.clear(
          req.user ? { id: req.user.id, username: req.user.username } : undefined,
          out,
        ),
      ),
  );
  app.post<{ Body: SeedOptions }>(
    "/api/maintenance/seed/phase1",
    body(SeedOptionsSchema),
    (req, reply) =>
      sendProgressStream(reply, (out) => options.service.seed(req.body, req.user || {}, out)),
  );
  app.post<{ Body: Phase2Options }>(
    "/api/maintenance/seed/phase2/start",
    body(SeedPhase2StartSchema),
    (req) => options.service.startJob(req.body || {}, req.user || {}),
  );
  for (const [path, run] of [
    ["pause", options.service.pauseJob],
    ["resume", options.service.resumeJob],
    ["stop", options.service.stopJob],
  ] as const)
    app.post<{ Body: { jobId: string } }>(
      `/api/maintenance/seed/phase2/${path}`,
      body(SeedPhase2JobSchema),
      (req) => run(req.body),
    );
  const SeedPhase2LogsQuerySchema = z.object({
    jobId: z.string().min(1, "jobId es requerido"),
    limit: z.coerce.number().int().min(1).max(1000).default(100),
  });
  app.get<{ Querystring: { jobId?: string } }>(
    "/api/maintenance/seed/phase2/status",
    query,
    (req) => options.service.status(req.query),
  );
  app.get<{ Querystring: { jobId: string; limit?: number } }>(
    "/api/maintenance/seed/phase2/logs",
    { ...query, preHandler: validateRequest("query", SeedPhase2LogsQuerySchema) },
    (req) => options.service.logs(req.query),
  );
};
