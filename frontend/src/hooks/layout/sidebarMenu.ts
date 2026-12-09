import type { ComponentType } from "react";
import {
  HomeIcon,
  ClockIcon,
  BookOpenIcon,
  CogIcon,
  UsersIcon,
  UserPlusIcon,
  CalendarDaysIcon,
  DocumentChartBarIcon,
  UserCircleIcon,
  ShieldIcon,
  CalculatorIcon,
  ChatBubbleLeftRightIcon,
  SparklesIcon,
} from "../../components/ui/icons/index";
import { ROUTES } from "../../constants";
import type { UserRole } from "../../types";
import { hasPermission } from "../../utils/permissions";

export interface SidebarMenuItem {
  to: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  end?: boolean;
  /** Marca opcional (ej. "Beta") para módulos en construcción. */
  badge?: string;
}

interface SidebarMenuParams {
  role?: UserRole;
  permissions?: string[];
  isControlInternoEnabled: boolean;
}

export const buildSidebarMenuByRole = ({
  role,
  permissions,
  isControlInternoEnabled,
}: SidebarMenuParams): SidebarMenuItem[] => {
  // Visibilidad por permiso efectivo (spec 124); sin permisos en sesión se
  // deriva del rol como fallback (ver utils/permissions).
  const subject = { role: role ?? "Usuario", permissions };
  const can = (permission: string) => hasPermission(subject, permission);
  const isElevatedRole = can("shifts.write");
  const isAdminOrElevated = can("users.read");
  const canManageEmployees = can("employees.write");

  // Rama trabajador: solo portal, sin paneles (spec 126: derivado de pages.*).
  if (can("pages.workerPortal") && !can("pages.dashboard") && !can("pages.supervisor")) {
    return [
      { to: ROUTES.WORKER_PORTAL, icon: UserCircleIcon, label: "Portal", end: true },
      { to: ROUTES.SHIFT_CALENDAR, icon: CalendarDaysIcon, label: "Calendario" },
    ];
  }

  // Rama auditoría: lectura operativa sin dashboard/panel/portal (Fiscalizador).
  if (
    can("audit.read") &&
    !can("pages.dashboard") &&
    !can("pages.supervisor") &&
    !can("pages.workerPortal")
  ) {
    return [
      { to: ROUTES.TIME_CONTROL, icon: ClockIcon, label: "Control" },
      ...(isControlInternoEnabled && can("pages.communications")
        ? [{ to: ROUTES.COMMUNICATIONS, icon: ChatBubbleLeftRightIcon, label: "Comunicados" }]
        : []),
      { to: ROUTES.SHIFT_CALENDAR, icon: CalendarDaysIcon, label: "Calendario" },
      { to: ROUTES.AUDIT_LOGS, icon: ShieldIcon, label: "Auditoría" },
    ];
  }

  const items: SidebarMenuItem[] = [];

  if (can("pages.dashboard") && isControlInternoEnabled) {
    items.push({ to: ROUTES.DASHBOARD, icon: HomeIcon, label: "Inicio", end: true });
  }

  if (can("pages.supervisor")) {
    items.push({
      to: ROUTES.SUPERVISOR_DASHBOARD,
      icon: DocumentChartBarIcon,
      label: "Supervisión",
      end: true,
    });
  }

  items.push({ to: ROUTES.TIME_CONTROL, icon: ClockIcon, label: "Control" });

  if (can("meters.read") && isControlInternoEnabled) {
    items.push({ to: ROUTES.LOGBOOK, icon: BookOpenIcon, label: "Libro" });
    items.push({ to: ROUTES.METER_READINGS, icon: CalculatorIcon, label: "Medidores" });
  }

  if (can("pages.communications") && isControlInternoEnabled) {
    items.push({ to: ROUTES.COMMUNICATIONS, icon: ChatBubbleLeftRightIcon, label: "Comunicados" });
  }

  items.push({ to: ROUTES.SHIFT_CALENDAR, icon: CalendarDaysIcon, label: "Calendario" });

  if (isElevatedRole) {
    items.push({ to: ROUTES.THEORETICAL_SHIFTS, icon: CalendarDaysIcon, label: "Turnos" });
    items.push({
      to: ROUTES.MONTHLY_PLANNING,
      icon: CalendarDaysIcon,
      label: "Planif. Mensual",
      badge: "Beta",
    });
  }

  if (canManageEmployees && !isAdminOrElevated) {
    items.push({
      to: `${ROUTES.PERSONNEL_MANAGEMENT}?tab=employees`,
      icon: UsersIcon,
      label: "Personal",
    });
  }

  if (isAdminOrElevated) {
    items.push({ to: ROUTES.PERSONNEL_MANAGEMENT, icon: UserPlusIcon, label: "Dotación" });
    items.push({ to: ROUTES.GOVERNANCE_HUB, icon: ShieldIcon, label: "Gobernanza" });
  }

  if (can("admin.read")) {
    items.push({ to: ROUTES.DESIGN_SYSTEM, icon: SparklesIcon, label: "Design System" });
  }

  if (can("configs.readSensitive")) {
    items.push({ to: ROUTES.CONFIGURATION, icon: CogIcon, label: "Config" });
  }
  return items;
};
