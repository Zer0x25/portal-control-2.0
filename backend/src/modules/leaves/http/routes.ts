import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { LeaveRecordSchema, LeaveQuerySchema } from "../../../models/schemas/leave.schemas";
import { validateRequest } from "../../../platform/fastify/validation";
import { requirePermission } from "../../../platform/fastify/permissions";
import type { LeaveFlows } from "../application/flows";
import type { LeaveQuery } from "../application/contracts";

export const leavesPlugin: FastifyPluginAsync<{
  service: LeaveFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const readRoute = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("leaves.read")],
  };
  const writeRoute = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("leaves.write")],
  };
  app.get<{ Querystring: LeaveQuery }>(
    "/api/leaves",
    { ...readRoute, preHandler: validateRequest("query", LeaveQuerySchema) },
    (req) => options.service.list(req.query, req.user),
  );
  app.post(
    "/api/leaves",
    { ...writeRoute, preHandler: validateRequest("body", LeaveRecordSchema) },
    async (req, reply) =>
      reply.code(201).send(await options.service.upsert(LeaveRecordSchema.parse(req.body))),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/leaves/:id",
    { ...writeRoute, preHandler: validateRequest("params", z.object({ id: z.string() })) },
    (req) => options.service.delete(req.params.id),
  );
};
