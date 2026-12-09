import type { onRequestHookHandler } from "fastify";
import { ForbiddenError } from "../../../utils/AppError";
import type { PermissionKey } from "./catalog";
import { subjectHasAnyPermission } from "./resolver";

/**
 * Guard factory de permisos (spec 124, AC2). Reemplaza las listas literales
 * de roles por módulo: la ruta declara el permiso que exige y la matriz
 * (código hoy, BD mañana) decide qué roles lo tienen.
 */
export function requirePermission(permission: PermissionKey): onRequestHookHandler {
  return async (request) => {
    if (!request.user || !subjectHasAnyPermission(request.user, [permission])) {
      throw new ForbiddenError(`Acceso denegado: se requiere el permiso ${permission}`);
    }
  };
}

/** Pase si el sujeto tiene al menos uno de los permisos (p. ej. records.punch | kiosk.punch). */
export function requireAnyPermission(...permissions: PermissionKey[]): onRequestHookHandler {
  return async (request) => {
    if (!request.user || !subjectHasAnyPermission(request.user, permissions)) {
      throw new ForbiddenError(
        `Acceso denegado: se requiere alguno de los permisos ${permissions.join(", ")}`,
      );
    }
  };
}
