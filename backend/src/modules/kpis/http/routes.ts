import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { KpiSummaryRequestSchema } from "../../../models/schemas/core.schemas";
import { validateRequest } from "../../../platform/fastify/validation";
import { requirePermission } from "../../../platform/fastify/permissions";
import type { KpiFlows } from "../application/flows";
import type { KpiInput } from "../application/contracts";
export const kpisPlugin: FastifyPluginAsync<{
  service: KpiFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const protectedRoute = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("kpis.read")],
  };
  app.post<{ Body: KpiInput }>(
    "/api/kpis/summary",
    { ...protectedRoute, preHandler: validateRequest("body", KpiSummaryRequestSchema) },
    (req) => options.service.summary(req.body),
  );
  app.post<{ Body: KpiInput }>(
    "/api/kpis/detailed-report",
    { ...protectedRoute, preHandler: validateRequest("body", KpiSummaryRequestSchema) },
    (req) => options.service.detailed(req.body),
  );
  app.post<{ Body: KpiInput }>(
    "/api/kpis/operational",
    { ...protectedRoute, preHandler: validateRequest("body", KpiSummaryRequestSchema) },
    (req) => options.service.operational(req.body),
  );
  // No functional query parameters; marker records the intentionally empty contract.
  app.get(
    "/api/kpis/overview",
    { ...protectedRoute, preHandler: validateRequest("query", z.unknown()) },
    () => options.service.overview(),
  );
  app.get(
    "/api/kpis/anomalies",
    { ...protectedRoute, preHandler: validateRequest("query", z.unknown()) },
    () => options.service.anomalies(),
  );
  app.get(
    "/api/kpis/daily-planning",
    { ...protectedRoute, preHandler: validateRequest("query", z.unknown()) },
    () => options.service.daily(),
  );
};
