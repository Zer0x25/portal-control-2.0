// Grupos de filtro alineados con AUDIT_CATEGORIES del backend (spec 155).
export const CATEGORY_GROUPS = [
  {
    name: "Sistema",
    categories: [
      { id: "AUTH", label: "Autenticación" },
      { id: "CONFIG", label: "Configuración" },
      { id: "SECURITY", label: "Seguridad" },
      { id: "SYSTEM_ERROR", label: "Errores de Sistema" },
    ],
  },
  {
    name: "Administración",
    categories: [
      { id: "USER_MGMT", label: "Gestión de Usuarios" },
      { id: "SHIFT_MGMT", label: "Gestión de Turnos" },
      { id: "OPERATIONS", label: "Operaciones" },
    ],
  },
  {
    name: "Control Horario",
    categories: [{ id: "CTRL_HOURS", label: "Gestión de Tiempo" }],
  },
  {
    name: "Datos e Infraestructura",
    categories: [
      { id: "DATA", label: "Datos" },
      { id: "CTRL_INTERNO_DB", label: "Control Interno DB" },
      { id: "SYSTEM", label: "Sistema" },
      { id: "API", label: "API" },
    ],
  },
];

export const SEVERITIES = [
  { id: "CRITICAL", label: "Crítico", color: "bg-token-status-error" },
  { id: "HIGH", label: "Alto", color: "bg-token-status-sin-marcaje" },
  { id: "WARNING", label: "Advertencia", color: "bg-token-status-warning" },
  { id: "INFO", label: "Información", color: "bg-token-status-colacion" },
];
