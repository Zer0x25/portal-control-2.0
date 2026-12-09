import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import {
  EmailConfigSchema,
  EmailRulesSchema,
  SendTestEmailSchema,
} from "../../../models/schemas/email.schemas";
import {
  ScheduledReportInputSchema,
  ScheduledReportUpdateSchema,
} from "../../../models/schemas/report.schemas";
import { validateRequest } from "../../../platform/fastify/validation";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import type { EmailReportFlows } from "../application/flows";
import type { EmailNotificationRules, ScheduledReportData } from "../application/contracts";
export const emailReportsPlugin: FastifyPluginAsync<{
  service: EmailReportFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const cfg = (permission: PermissionKey) => ({
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  const noQuery = (permission: PermissionKey) => ({
    ...cfg(permission),
    preHandler: validateRequest("query", z.unknown()),
  });
  const id = (permission: PermissionKey) => ({
    ...cfg(permission),
    preHandler: validateRequest("params", z.object({ id: z.string() })),
  });
  // Verify validation is owned by the shared flow to retain its custom error message.
  app.post(
    "/api/email/verify",
    { ...cfg("email.write"), preHandler: validateRequest("body", z.unknown()) },
    (req) => options.service.verify(req.body),
  );
  app.get("/api/email/config", noQuery("email.read"), () => options.service.config());
  app.post(
    "/api/email/config",
    { ...cfg("email.write"), preHandler: validateRequest("body", EmailConfigSchema) },
    (req) => options.service.saveConfig(req.body),
  );
  app.get("/api/email/rules", noQuery("email.read"), () => options.service.rules());
  app.post<{ Body: EmailNotificationRules }>(
    "/api/email/rules",
    { ...cfg("email.write"), preHandler: validateRequest("body", EmailRulesSchema) },
    (req) => options.service.saveRules(req.body),
  );
  app.post<{ Body: { to: string; subject: string; message: string } }>(
    "/api/email/send-test",
    { ...cfg("email.write"), preHandler: validateRequest("body", SendTestEmailSchema) },
    (req) => options.service.send(req.body),
  );
  app.get("/api/scheduled-reports", noQuery("scheduledReports.read"), () => options.service.list());
  app.get<{ Params: { id: string } }>(
    "/api/scheduled-reports/:id",
    id("scheduledReports.read"),
    (req) => options.service.get(req.params.id),
  );
  app.post<{ Body: ScheduledReportData }>(
    "/api/scheduled-reports",
    {
      ...cfg("scheduledReports.write"),
      preHandler: validateRequest("body", ScheduledReportInputSchema),
    },
    async (req, reply) =>
      reply.code(201).send(await options.service.create(req.body, req.user?.username)),
  );
  app.put<{ Params: { id: string }; Body: Partial<ScheduledReportData> }>(
    "/api/scheduled-reports/:id",
    {
      ...cfg("scheduledReports.write"),
      preHandler: validateRequest("body", ScheduledReportUpdateSchema),
    },
    (req) => options.service.update(req.params.id, req.body),
  );
  app.patch<{ Params: { id: string } }>(
    "/api/scheduled-reports/:id/toggle",
    id("scheduledReports.write"),
    (req) => options.service.toggle(req.params.id),
  );
  app.delete<{ Params: { id: string } }>(
    "/api/scheduled-reports/:id",
    id("scheduledReports.write"),
    async (req, reply) => {
      await options.service.remove(req.params.id);
      return reply.code(204).send();
    },
  );
};
