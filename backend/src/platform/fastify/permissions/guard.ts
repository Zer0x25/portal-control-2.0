import type { onRequestHookHandler } from "fastify";
import { ForbiddenError } from "../../../utils/AppError";
import { getPermission, type PermissionKey } from "./catalog";
import { effectivePermissions, subjectHasAnyPermission } from "./resolver";
import { recordPermissionUsage } from "../../../services/permissions/permissionUsageTracker";

/**
 * Guard factory de permisos (spec 124, AC2/AC8). Reemplaza las listas literales
 * de roles por módulo: la ruta declara el permiso que exige y la matriz
 * (código hoy, BD mañana) decide qué roles lo tienen.
 *
 * Los permisos declarados `requiresMfa` en el catálogo exigen además MFA
 * habilitado en la cuenta. Rollback operativo: `PERMISSIONS_REQUIRE_MFA=false`
 * desactiva solo la exigencia MFA (los permisos se siguen exigiendo).
 * En `NODE_ENV=development` la exigencia MFA no bloquea (modo dev local);
 * en cualquier otro entorno (incluido sin NODE_ENV) se aplica fail-closed.
 */
function assertMfaIfRequired(
  user: { mfaEnabled?: boolean } | undefined,
  satisfied: readonly PermissionKey[],
): void {
  if (process.env.PERMISSIONS_REQUIRE_MFA === "false") return;
  if (process.env.NODE_ENV === "development") return;
  const sensitive = satisfied.filter((permission) => getPermission(permission)?.requiresMfa);
  if (sensitive.length > 0 && user?.mfaEnabled !== true) {
    throw new ForbiddenError(
      `Acceso denegado: ${sensitive.join(", ")} requiere MFA habilitado en tu cuenta`,
    );
  }
}

export function requirePermission(permission: PermissionKey): onRequestHookHandler {
  const handler: onRequestHookHandler = async (request) => {
    if (!request.user || !subjectHasAnyPermission(request.user, [permission])) {
      throw new ForbiddenError(`Acceso denegado: se requiere el permiso ${permission}`);
    }
    assertMfaIfRequired(request.user, [permission]);
    // Analítica de uso (spec 128): solo tras autorizar; nunca bloquea.
    recordPermissionUsage(permission);
  };
  // Etiqueta para el índice de rutas (spec 125): `getHookPermissions` la lee
  // al registrar la ruta; no altera la ejecución del guard.
  return Object.assign(handler, { requiredPermissions: [permission] as readonly PermissionKey[] });
}

/**
 * Metadato declarativo (spec 126): la ruta exige también una regla contextual
 * que decide el handler (p. ej. `users.write` **o** el propio usuario). Este
 * hook no autoriza nada: solo etiqueta el permiso y la nota para que el
 * índice de rutas no mienta mostrando la ruta como «solo autenticada».
 */
export function conditionalPermission(
  permission: PermissionKey,
  note: string,
): onRequestHookHandler {
  const handler: onRequestHookHandler = async () => undefined;
  return Object.assign(handler, {
    requiredPermissions: [permission] as readonly PermissionKey[],
    permissionNote: note,
  });
}

/** Pase si el sujeto tiene al menos uno de los permisos (p. ej. records.punch | kiosk.punch). */
export function requireAnyPermission(...permissions: PermissionKey[]): onRequestHookHandler {
  const handler: onRequestHookHandler = async (request) => {
    if (!request.user || !subjectHasAnyPermission(request.user, permissions)) {
      throw new ForbiddenError(
        `Acceso denegado: se requiere alguno de los permisos ${permissions.join(", ")}`,
      );
    }
    assertMfaIfRequired(request.user, permissions);
    // Analítica de uso (spec 128): se cuentan solo los permisos que el
    // sujeto efectivamente posee (los satisfechos), no todo el arreglo.
    const owned = effectivePermissions(request.user);
    for (const permission of permissions) {
      if (owned.includes(permission)) recordPermissionUsage(permission);
    }
  };
  return Object.assign(handler, {
    requiredPermissions: [...permissions] as readonly PermissionKey[],
  });
}
