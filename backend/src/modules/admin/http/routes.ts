import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import { validateRequest } from "../../../platform/fastify/validation";
import { RestoreBackupSchema } from "../../../models/schemas/core.schemas";
import {
  PurgeSessionsBodySchema,
  ResetPasswordBodySchema,
} from "../../../models/schemas/admin.schemas";
import type { AdminFlows } from "../application/flows";
export const adminPlugin: FastifyPluginAsync<{
  service: AdminFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const base = { config: { requiresAuth: true }, onRequest: [options.authenticate] };
  const withPermission = (permission: PermissionKey) => ({
    ...base,
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  const query = (permission: PermissionKey) => ({
    ...withPermission(permission),
    preHandler: validateRequest("query", z.unknown()),
  });
  const command = (permission: PermissionKey) => ({
    ...withPermission(permission),
    preHandler: validateRequest("body", z.unknown()),
  });
  for (const [path, read] of [
    ["stats", options.service.stats],
    ["diagnose-autoclose", options.service.diagnosis],
    ["security-insights", options.service.insights],
    ["integrity-status", options.service.status],
    ["backups", options.service.backups],
  ] as const)
    app.get(`/api/admin/${path}`, query("admin.read"), async () => read());
  app.post("/api/admin/trigger-autoclose", command("admin.autoclose"), (req) =>
    options.service.autoClose(req.user || {}),
  );
  app.post("/api/admin/trigger-accounting-autoclose", command("admin.accountingAutoclose"), (req) =>
    options.service.accountingClose(req.user || {}),
  );
  app.post("/api/admin/trigger-backup", command("admin.backup"), async (req, reply) => {
    await options.service.backup(req.user || {}, (body) => {
      reply.send(body);
    });
    return reply;
  });
  app.post("/api/admin/restart", command("admin.restart"), async (req, reply) => {
    await options.service.restart(req.user || {}, (body) => {
      reply.send(body);
    });
    return reply;
  });
  app.post<{ Body: { username?: string } }>(
    "/api/admin/purge-sessions",
    {
      ...withPermission("admin.purgeSessions"),
      preHandler: validateRequest("body", PurgeSessionsBodySchema),
    },
    (req) => options.service.purge(req.body, req.user || {}),
  );
  app.post<{ Body: { username: string; newPassword: string } }>(
    "/api/admin/reset-password",
    {
      ...withPermission("admin.passwordReset"),
      preHandler: validateRequest("body", ResetPasswordBodySchema),
    },
    (req) => options.service.resetPassword(req.body, req.user || {}),
  );
  app.post<{ Body: { filename: string } }>(
    "/api/admin/restore",
    {
      ...withPermission("admin.restore"),
      preHandler: validateRequest("body", RestoreBackupSchema),
    },
    async (req, reply) => {
      await options.service.restore(req.body, req.user || {}, (body) => {
        reply.send(body);
      });
      return reply;
    },
  );
  app.get("/api/admin/permissions/matrix", query("permissions.read"), async () =>
    options.service.permissionMatrix(),
  );
  app.put<{ Params: { roleKey: string }; Body: { permissions: string[] } }>(
    "/api/admin/permissions/roles/:roleKey",
    {
      ...withPermission("permissions.manage"),
      preHandler: [
        validateRequest("params", z.object({ roleKey: z.string().min(1).max(100) })),
        validateRequest(
          "body",
          z.object({ permissions: z.array(z.string().min(1).max(100)).max(500) }),
        ),
      ],
    },
    (req) =>
      options.service.updateRolePermissions(
        req.params.roleKey,
        req.body.permissions,
        req.user || {},
      ),
  );
};
