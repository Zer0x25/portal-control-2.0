import type {} from "../../../platform/fastify/types";
import type { FastifyPluginAsync, onRequestHookHandler } from "fastify";
import { PassThrough } from "node:stream";
import { z } from "zod";
import {
  EmployeeSchema,
  EmployeeQuerySchema,
  BulkEmployeeSchema,
} from "../../../models/schemas/employee.schemas";
import { validateRequest } from "../../../platform/fastify/validation";
import { ForbiddenError } from "../../../utils/AppError";
import {
  conditionalPermission,
  requirePermission,
  subjectHasPermission,
} from "../../../platform/fastify/permissions";
import { employeeClockingOptionsResponse } from "./responseSchemas";
import type { ExcelHttpStream } from "../../../utils/httpStream";
import type { EmployeeFlows } from "../application/flows";
import type {
  EmployeeCreateInput,
  EmployeeUpdateInput,
  EmployeeBulkInput,
  EmployeeQuery,
} from "../application/contracts";

export interface EmployeesHttpService extends EmployeeFlows {
  exportExcel(
    stream: ExcelHttpStream,
    filters: { search?: string; status?: string; area?: string },
  ): Promise<void>;
}
export interface EmployeesPluginOptions {
  service: EmployeesHttpService;
  authenticate: onRequestHookHandler;
}
export const employeesPlugin: FastifyPluginAsync<EmployeesPluginOptions> = async (app, options) => {
  const read = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("employees.read")],
  };
  const authOnly = { config: { requiresAuth: true }, onRequest: options.authenticate };
  const write = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("employees.write")],
  };
  const exportRoute = {
    config: { requiresAuth: true },
    onRequest: [options.authenticate, requirePermission("employees.export")],
  };
  app.get<{ Querystring: EmployeeQuery }>(
    "/api/employees/kiosk",
    { preHandler: validateRequest("query", EmployeeQuerySchema) },
    async (request) => options.service.list(request.query),
  );
  app.get(
    "/api/employees/clocking-options",
    { ...authOnly, schema: { response: { 200: employeeClockingOptionsResponse } } },
    async (request) => options.service.listClockingOptions(request.user),
  );
  app.get<{ Querystring: EmployeeQuery }>(
    "/api/employees",
    { ...read, preHandler: validateRequest("query", EmployeeQuerySchema) },
    async (request) => options.service.list(request.query, request.user),
  );
  app.post<{ Body: EmployeeCreateInput }>(
    "/api/employees",
    { ...write, preHandler: validateRequest("body", EmployeeSchema) },
    async (request, reply) =>
      reply
        .code(201)
        .send(await options.service.create(request.body, request.user?.username || "SYSTEM")),
  );
  app.put<{ Params: { id: string }; Body: EmployeeUpdateInput }>(
    "/api/employees/:id",
    {
      config: { requiresAuth: true },
      // El handler decide: employees.write o el propio kiosco (solo PIN).
      onRequest: [
        options.authenticate,
        conditionalPermission("employees.write", "o el propio empleado vía kiosco (solo su PIN)"),
      ],
      preHandler: [
        validateRequest("params", z.object({ id: z.string() })),
        validateRequest("body", EmployeeSchema.partial()),
      ],
    },
    async (request) => {
      const role = request.user?.role;
      const isSupervisorOrAbove =
        request.user !== undefined && subjectHasPermission(request.user, "employees.write");
      const isKioskSelf =
        role === "Kiosk_Employee" &&
        (request.user?.employeeId
          ? request.user.employeeId === request.params.id
          : request.user?.id === request.params.id);
      if (!isSupervisorOrAbove && !isKioskSelf) {
        throw new ForbiddenError("Acceso denegado: Se requieren permisos de Supervisor o superior");
      }
      if (isKioskSelf && typeof request.body.pin !== "string") {
        throw new ForbiddenError("Token de kiosco solo puede actualizar su PIN de 4 dígitos");
      }
      const payload: EmployeeUpdateInput = isKioskSelf ? { pin: request.body.pin } : request.body;
      return options.service.update(request.params.id, payload, request.user?.username || "SYSTEM");
    },
  );
  app.post<{ Body: EmployeeBulkInput[] }>(
    "/api/employees/bulk",
    {
      ...write,
      bodyLimit: 10 * 1024 * 1024,
      preHandler: validateRequest("body", BulkEmployeeSchema),
    },
    async (request) => options.service.bulk(request.body, request.user?.username || "SYSTEM"),
  );
  app.get<{ Querystring: { search?: string; status?: string; area?: string } }>(
    "/api/employees/export",
    { ...exportRoute, preHandler: validateRequest("query", EmployeeQuerySchema) },
    async (request, reply) => {
      reply.header(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      reply.header("Content-Disposition", "attachment; filename=lista_empleados.xlsx");
      const output = new PassThrough();
      const sink = Object.assign(output, {
        get headersSent() {
          return reply.raw.headersSent;
        },
        setHeader: (name: string, value: string) => reply.header(name, value),
        status: (code: number) => ({
          json: (body: { message: string }) => {
            reply.code(code);
            output.end(JSON.stringify(body));
          },
        }),
      });
      // Object.assign copies accessors as values; preserve the live committed-header state.
      Object.defineProperty(sink, "headersSent", { get: () => reply.raw.headersSent });
      const exporting = options.service.exportExcel(sink, request.query);
      reply.send(output);
      try {
        await exporting;
      } catch (error) {
        if (!reply.raw.headersSent) {
          reply.code(500);
          if (!output.writableEnded)
            output.end(JSON.stringify({ message: "Error al exportar empleados" }));
        } else if (!output.writableEnded) output.end();
        app.log.error({ err: error }, "Employee export failed");
      }
      return reply;
    },
  );
};
