import {
  codePermissionResolver,
  type PermissionResolver,
} from "../../platform/fastify/permissions/resolver";
import { createDbPermissionResolver } from "./dbResolver";

let singleton: PermissionResolver | undefined;

/**
 * Resolver según `PERMISSIONS_SOURCE` (spec 124): `db` lee las asignaciones
 * editables; cualquier otro valor usa el catálogo en código. Singleton para
 * compartir la caché por revisión entre HTTP y login.
 */
export function getConfiguredPermissionResolver(): PermissionResolver {
  if (!singleton) {
    singleton =
      process.env.PERMISSIONS_SOURCE === "db"
        ? createDbPermissionResolver()
        : codePermissionResolver;
  }
  return singleton;
}
