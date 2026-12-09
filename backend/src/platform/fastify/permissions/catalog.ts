/**
 * Catálogo único de permisos (spec 124, ADR-0036).
 *
 * Fuente versionada de la matriz: cada permiso `recurso:acción` declara a qué
 * roles legacy se concede por defecto. Los defaults reproducen la matriz
 * vigente extraída de los guards por módulo (tabla en
 * `specs/124-permisos-rbac/plan.md`); cambiarlos es cambiar comportamiento y
 * debe reflejarse en el snapshot de `tests/unit/permissionsCatalog.test.ts`.
 */
export interface PermissionDefinition {
  key: string;
  description: string;
  category: string;
  /** Exigirá MFA cuando se active la Fase 6 (spec 124, AC8). */
  requiresMfa?: boolean;
  /** Roles legacy con el permiso por defecto. */
  roles: readonly string[];
}

const SA = "Super_Administrador";
const AD = "Administrador";
const SU = "Supervisor";
const RC = "Reloj_Control";
const FI = "Fiscalizador";
const US = "Usuario";
const KIOSK = "Kiosk_Employee";

/** Todos los roles autenticados (guard `authenticate` sin chequeo de rol). */
const ALL_AUTH = [SA, AD, SU, RC, FI, US] as const;
/** El `supervisor` de la mayoría de los módulos operativos. */
const SUPERVISOR_OPS = [SA, AD, SU, RC] as const;
/** `elevated` histórico: Super_Administrador o Administrador. */
const ELEVATED = [SA, AD] as const;

export const PERMISSIONS: readonly PermissionDefinition[] = [
  // records / control horario
  {
    key: "records.read",
    description: "Listar y consultar jornadas",
    category: "records",
    roles: ALL_AUTH,
  },
  {
    key: "records.readOwn",
    description: "Leer las propias jornadas marcadas (token kiosco)",
    category: "records",
    roles: [KIOSK],
  },
  {
    key: "records.punch",
    description: "Registrar marcajes",
    category: "records",
    roles: [SA, AD, RC, US],
  },
  {
    key: "records.write",
    description: "Crear, editar y eliminar jornadas",
    category: "records",
    roles: [SA, AD, RC],
  },
  {
    key: "records.indicators",
    description: "Indicadores de jornadas por id",
    category: "records",
    roles: [SA, AD, SU, RC, FI],
  },
  {
    key: "records.integrityVerify",
    description: "Verificación de integridad de jornadas",
    category: "records",
    roles: SUPERVISOR_OPS,
  },
  {
    // Spec 126: antes los exports de reportes solo exigían autenticación.
    key: "records.export",
    description: "Exportar reportes de jornadas en PDF o Excel",
    category: "records",
    roles: ALL_AUTH,
  },
  // correcciones
  {
    key: "corrections.read",
    description: "Consultar solicitudes de corrección",
    category: "corrections",
    roles: ALL_AUTH,
  },
  {
    key: "corrections.create",
    description: "Solicitar una corrección",
    category: "corrections",
    roles: ALL_AUTH,
  },
  {
    key: "corrections.resolve",
    description: "Aprobar o rechazar correcciones",
    category: "corrections",
    roles: [SA, AD, SU],
  },
  // personas y usuarios
  {
    key: "employees.read",
    description: "Consultar empleados",
    category: "employees",
    roles: ALL_AUTH,
  },
  {
    key: "employees.write",
    description: "Crear y editar empleados",
    category: "employees",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "employees.export",
    description: "Exportar nómina de empleados",
    category: "employees",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "users.read",
    description: "Listar cuentas de acceso",
    category: "users",
    roles: ELEVATED,
  },
  {
    key: "users.write",
    description:
      "Crear y editar cuentas (el servicio impide a Administrador tocar Super_Administrador)",
    category: "users",
    roles: ELEVATED,
  },
  {
    key: "users.delete",
    description: "Eliminar cuentas (misma regla de servicio)",
    category: "users",
    roles: ELEVATED,
  },
  // turnos, planificación y feriados
  {
    key: "shifts.read",
    description: "Consultar patrones y asignaciones",
    category: "shifts",
    roles: ALL_AUTH,
  },
  {
    key: "shifts.write",
    description: "Gestionar patrones, asignaciones y plan mensual",
    category: "shifts",
    roles: [SA, AD, SU],
  },
  {
    key: "holidays.read",
    description: "Consultar feriados",
    category: "holidays",
    roles: ALL_AUTH,
  },
  {
    key: "holidays.write",
    description: "Gestionar y sincronizar feriados",
    category: "holidays",
    roles: [SA, AD, SU],
  },
  {
    key: "leaves.read",
    description: "Consultar permisos y ausencias",
    category: "leaves",
    roles: [SA, AD, SU, RC, FI],
  },
  {
    key: "leaves.write",
    description: "Gestionar permisos y ausencias",
    category: "leaves",
    roles: [SA, AD, SU],
  },
  // configuración y correo
  {
    key: "configs.read",
    description: "Leer configuración (sin valores sensibles salvo permiso específico)",
    category: "configs",
    roles: ALL_AUTH,
  },
  {
    key: "configs.readSensitive",
    description: "Leer claves de configuración sensibles",
    category: "configs",
    roles: ELEVATED,
  },
  {
    key: "configs.write",
    description: "Modificar configuración del sistema",
    category: "configs",
    roles: [SA],
  },
  {
    key: "email.read",
    description: "Ver configuración y reglas de correo",
    category: "email",
    roles: ELEVATED,
  },
  {
    key: "email.write",
    description: "Modificar correo y reportes programados",
    category: "email",
    roles: ELEVATED,
  },
  {
    key: "scheduledReports.read",
    description: "Listar reportes programados",
    category: "email",
    roles: ELEVATED,
  },
  {
    key: "scheduledReports.write",
    description: "Gestionar reportes programados",
    category: "email",
    roles: ELEVATED,
  },
  // auditoría e integridad
  {
    key: "audit.read",
    description: "Consultar auditoría e integridad",
    category: "audit",
    roles: [SA, AD, FI],
  },
  {
    key: "audit.write",
    description: "Creación, limpieza y verificación de auditoría",
    category: "audit",
    roles: ELEVATED,
  },
  {
    key: "audit.export",
    description: "Exportar auditoría",
    category: "audit",
    roles: [SA, AD, FI],
  },
  // operación diaria
  {
    key: "kpis.read",
    description: "Tableros e indicadores KPI",
    category: "kpis",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "meters.read",
    description: "Consultar medidores",
    category: "meters",
    roles: [SA, AD, RC],
  },
  {
    key: "meters.write",
    description: "Gestionar medidores",
    category: "meters",
    roles: [SA, AD, RC],
  },
  {
    key: "notes.read",
    description: "Consultar novedades",
    category: "notes",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "notes.write",
    description: "Gestionar novedades",
    category: "notes",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "shiftReports.read",
    description: "Consultar partes de turno",
    category: "shiftReports",
    roles: [SA, AD, RC],
  },
  {
    key: "shiftReports.write",
    description: "Gestionar partes de turno",
    category: "shiftReports",
    roles: [SA, AD, RC],
  },
  {
    key: "importExport.import",
    description: "Importar datos",
    category: "importExport",
    roles: SUPERVISOR_OPS,
  },
  {
    key: "importExport.export",
    description: "Exportar datos y reportes",
    category: "importExport",
    roles: SUPERVISOR_OPS,
  },
  // administración y sistema (solo Super_Administrador)
  {
    key: "admin.read",
    description: "Estadísticas e insights de administración",
    category: "admin",
    roles: [SA],
  },
  {
    key: "admin.backup",
    description: "Disparar y listar respaldos",
    category: "admin",
    roles: [SA],
  },
  {
    key: "admin.restore",
    description: "Restaurar un respaldo",
    category: "admin",
    requiresMfa: true,
    roles: [SA],
  },
  {
    key: "admin.autoclose",
    description: "Disparar auto-cierre de jornadas",
    category: "admin",
    roles: [SA],
  },
  {
    key: "admin.accountingAutoclose",
    description: "Disparar cierre contable",
    category: "admin",
    roles: [SA],
  },
  {
    key: "admin.purgeSessions",
    description: "Purgar sesiones activas",
    category: "admin",
    roles: [SA],
  },
  {
    key: "admin.passwordReset",
    description: "Resetear contraseñas de usuarios",
    category: "admin",
    requiresMfa: true,
    roles: [SA],
  },
  {
    key: "admin.restart",
    description: "Reiniciar el runtime",
    category: "admin",
    requiresMfa: true,
    roles: [SA],
  },
  {
    key: "maintenance.seed",
    description: "Ejecutar seeding y mantenimiento",
    category: "maintenance",
    roles: [SA],
  },
  {
    key: "maintenance.clearDatabase",
    description: "Limpiar la base de datos",
    category: "maintenance",
    requiresMfa: true,
    roles: [SA],
  },
  {
    key: "auth.mfaConfigure",
    description: "Configurar MFA de terceros (setup)",
    category: "auth",
    roles: [SA],
  },
  {
    key: "health.readDetailed",
    description: "Salud detallada de la aplicación",
    category: "health",
    roles: [SA],
  },
  // RBAC en BD (Fases 3-5): leer y modificar la matriz
  {
    key: "permissions.read",
    description: "Ver la matriz de permisos",
    category: "permissions",
    roles: [SA],
  },
  {
    key: "permissions.manage",
    description: "Modificar la matriz de permisos",
    category: "permissions",
    requiresMfa: true,
    roles: [SA],
  },
  // Páginas del frontend (spec 126): la visibilidad de cada vista se deriva
  // de estos permisos, con defaults equivalentes a los requiredRoles previos.
  // No gatean rutas HTTP: son UI-only, pero viven en el mismo catálogo para
  // que la matriz las gobierne. SA incluye workerPortal por el invariante
  // «SA tiene todo el staff» (salvedad de la spec 126, AC3).
  {
    key: "pages.dashboard",
    description: "Acceder al Dashboard principal",
    category: "pages",
    roles: [SA, AD, RC],
  },
  {
    key: "pages.supervisor",
    description: "Acceder al panel del Supervisor",
    category: "pages",
    roles: [SA, AD, SU],
  },
  {
    key: "pages.communications",
    description: "Acceder a Comunicaciones",
    category: "pages",
    roles: [SA, AD, SU, RC, FI],
  },
  {
    key: "pages.workerPortal",
    description: "Acceder al Portal del trabajador",
    category: "pages",
    roles: [SA, US],
  },
  // credencial kiosco: solo marcaje por PIN
  {
    key: "kiosk.punch",
    description: "Marcar desde kiosco con PIN de empleado",
    category: "kiosk",
    roles: [KIOSK],
  },
];

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map(
  (p) => p.key as PermissionKey,
);

const BY_KEY = new Map(PERMISSIONS.map((p) => [p.key, p]));

export function isPermissionKey(key: string): key is PermissionKey {
  return BY_KEY.has(key);
}

export function getPermission(key: string): PermissionDefinition | undefined {
  return BY_KEY.get(key);
}

/** Roles legacy asignables (sin `Archivado`: es estado de cuenta, no rol). */
export const ASSIGNABLE_ROLES = [SA, AD, SU, RC, FI, US] as const;

const ROLE_PERMISSIONS: ReadonlyMap<string, readonly PermissionKey[]> = (() => {
  const byRole = new Map<string, PermissionKey[]>();
  for (const permission of PERMISSIONS) {
    for (const role of permission.roles) {
      const list = byRole.get(role) ?? [];
      list.push(permission.key as PermissionKey);
      byRole.set(role, list);
    }
  }
  return byRole;
})();

/** Permisos por defecto de un rol legacy (`Archivado`/desconocidos: ninguno). */
export function permissionsForRole(role: string | undefined): readonly PermissionKey[] {
  if (!role) return [];
  return ROLE_PERMISSIONS.get(role) ?? [];
}

export function roleHasPermission(role: string | undefined, permission: string): boolean {
  return permissionsForRole(role).includes(permission as PermissionKey);
}

/** Roles legacy a los que el catálogo concede `permission` por defecto. */
export function rolesWithPermission(permission: string): readonly string[] {
  return BY_KEY.get(permission)?.roles ?? [];
}
