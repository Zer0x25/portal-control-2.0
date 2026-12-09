import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { validateRequest } from "../../../platform/fastify/validation";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import type { MeterFlows } from "../application/flows";
import type { MeterListParams } from "../application/contracts";
import {
  MeterReadingQuerySchema,
  BulkMeterReadingSchema,
} from "../../../models/schemas/meter.schemas";
export const metersPlugin: FastifyPluginAsync<{
  service: MeterFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const base = (permission: PermissionKey) => ({
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  app.get<{ Querystring: MeterListParams }>(
    "/api/meters",
    { ...base("meters.read"), preHandler: validateRequest("query", MeterReadingQuerySchema) },
    (req) => options.service.list(req.query),
  );
  app.post(
    "/api/meters/bulk",
    { ...base("meters.write"), preHandler: validateRequest("body", BulkMeterReadingSchema) },
    async (req, reply) =>
      reply.code(201).send(await options.service.create(req.body, req.user?.username || "")),
  );
};
