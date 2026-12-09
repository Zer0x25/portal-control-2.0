import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { z } from "zod";
import { validateRequest } from "../../../platform/fastify/validation";
import { requirePermission, type PermissionKey } from "../../../platform/fastify/permissions";
import type { NoteFlows } from "../application/flows";
import type { NoteListParams } from "../application/contracts";
import { QuickNoteQuerySchema, QuickNoteSchema } from "../../../models/schemas/note.schemas";
export const notesPlugin: FastifyPluginAsync<{
  service: NoteFlows;
  authenticate: onRequestHookHandler;
}> = async (app, options) => {
  const base = (permission: PermissionKey) => ({
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission(permission)],
  });
  const id = {
    ...base("notes.write"),
    preHandler: validateRequest("params", z.object({ id: z.string() })),
  };
  app.get<{ Querystring: NoteListParams }>(
    "/api/notes",
    { ...base("notes.read"), preHandler: validateRequest("query", QuickNoteQuerySchema) },
    (req) => options.service.list(req.query),
  );
  app.post(
    "/api/notes",
    { ...base("notes.write"), preHandler: validateRequest("body", QuickNoteSchema) },
    async (req, reply) =>
      reply.code(201).send(await options.service.create(req.body, req.user?.username || "")),
  );
  app.put<{ Params: { id: string } }>("/api/notes/:id", id, (req) =>
    options.service.archive(req.params.id, req.user?.username || ""),
  );
  app.delete<{ Params: { id: string } }>("/api/notes/:id", id, (req) =>
    options.service.remove(req.params.id, req.user?.username || ""),
  );
};
