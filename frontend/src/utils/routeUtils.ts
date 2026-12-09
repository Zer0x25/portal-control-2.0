import type { User } from "../types/index";
import { ROUTES } from "../constants";
import { hasPermission } from "./permissions";

/**
 * Ruta de aterrizaje derivada de los permisos de página efectivos (spec 126),
 * equivalente al antiguo mapa por rol: portal solo si no hay dashboard ni
 * panel; panel si no hay dashboard; control de tiempo si no hay ninguna de
 * las tres (Fiscalizador); en el resto manda el dashboard (o el panel si el
 * control interno está deshabilitado). El fallback por rol de
 * `utils/permissions` cubre sesiones legacy sin `permissions[]`.
 */
export const getDefaultRoute = (
  subject: Pick<User, "role" | "permissions"> | null | undefined,
  isControlInternoEnabled: boolean = true,
): string => {
  const hasDashboard = hasPermission(subject, "pages.dashboard");
  const hasSupervisor = hasPermission(subject, "pages.supervisor");
  const hasWorkerPortal = hasPermission(subject, "pages.workerPortal");

  if (hasWorkerPortal && !hasDashboard && !hasSupervisor) {
    return ROUTES.WORKER_PORTAL;
  }
  if (hasSupervisor && !hasDashboard) {
    return ROUTES.SUPERVISOR_DASHBOARD;
  }
  if (!hasDashboard && !hasSupervisor && !hasWorkerPortal) {
    return ROUTES.TIME_CONTROL;
  }
  return isControlInternoEnabled ? ROUTES.DASHBOARD : ROUTES.SUPERVISOR_DASHBOARD;
};

/** Compatibilidad para llamados que solo conocen el rol (tests legacy). */
export const getDefaultRouteForRole = (
  role: User["role"],
  isControlInternoEnabled: boolean = true,
): string => getDefaultRoute({ role }, isControlInternoEnabled);
