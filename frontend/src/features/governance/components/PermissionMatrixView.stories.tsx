import type { Meta, StoryObj } from "@storybook/react-vite";
import PermissionMatrixView from "./PermissionMatrixView";
import type { PermissionMatrixData } from "../../../services/permissionMatrixService";

const permissions: PermissionMatrixData["permissions"] = [
  {
    key: "records.read",
    description: "Listar y consultar jornadas",
    category: "records",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "records.write",
    description: "Crear, editar y eliminar jornadas",
    category: "records",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "admin.restore",
    description: "Restaurar un respaldo",
    category: "admin",
    requiresMfa: true,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "permissions.manage",
    description: "Modificar la matriz de permisos",
    category: "permissions",
    requiresMfa: true,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "pages.workerPortal",
    description: "Acceder a Mi portal (página)",
    category: "pages",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
];

const matrix: PermissionMatrixData = {
  source: "db",
  permissions,
  roles: [
    {
      key: "Super_Administrador",
      name: "Super_Administrador",
      permissions: ["records.read", "records.write", "admin.restore", "permissions.manage"],
    },
    { key: "Usuario", name: "Usuario", permissions: ["records.read"] },
  ],
  routes: [
    { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
    { method: "POST", url: "/api/records", authenticated: true, permissions: ["records.write"] },
    { method: "PUT", url: "/api/records/:id", authenticated: true, permissions: ["records.write"] },
    {
      method: "DELETE",
      url: "/api/records/:id",
      authenticated: true,
      permissions: ["records.write"],
    },
    { method: "GET", url: "/api/health", authenticated: false, permissions: [] },
    { method: "GET", url: "/api/auth/me", authenticated: true, permissions: [] },
  ],
};

const groupedVisible: Array<[string, typeof permissions]> = [
  ["admin", permissions.filter((p) => p.category === "admin")],
  ["pages", permissions.filter((p) => p.category === "pages")],
  ["permissions", permissions.filter((p) => p.category === "permissions")],
  ["records", permissions.filter((p) => p.category === "records")],
];

const baseArgs = {
  loading: false,
  error: null,
  matrix,
  selectedRoleKey: "Usuario",
  onSelectRole: () => undefined,
  draft: ["records.read"],
  onTogglePermission: () => undefined,
  onRequestSave: () => undefined,
  canManage: true,
  saving: false,
  hasChanges: false,
  confirming: false,
  onConfirmSave: () => undefined,
  onCancelSave: () => undefined,
  diff: { added: [], removed: [] },
  diffDetails: { added: [], removed: [] },
  query: "",
  onQueryChange: () => undefined,
  filter: "all" as const,
  onFilterChange: () => undefined,
  viewMode: "matrix" as const,
  onViewModeChange: () => undefined,
  routeQuery: "",
  onRouteQueryChange: () => undefined,
  groupedVisible,
  categoryCounts: {
    admin: { active: 0, total: 1 },
    pages: { active: 0, total: 1 },
    permissions: { active: 0, total: 1 },
    records: { active: 1, total: 2 },
  },
  routesByPermission: {
    "records.read": [
      { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
    ],
    "records.write": [
      { method: "POST", url: "/api/records", authenticated: true, permissions: ["records.write"] },
      {
        method: "PUT",
        url: "/api/records/:id",
        authenticated: true,
        permissions: ["records.write"],
      },
      {
        method: "DELETE",
        url: "/api/records/:id",
        authenticated: true,
        permissions: ["records.write"],
      },
    ],
  },
  permissionKinds: {
    "records.read": { read: true, write: false },
    "records.write": { read: false, write: true },
  },
  routeRows: [
    {
      method: "GET",
      url: "/api/health",
      kind: "read" as const,
      authenticated: false,
      permissions: [],
      roles: [],
    },
    {
      method: "GET",
      url: "/api/records",
      kind: "read" as const,
      authenticated: true,
      permissions: ["records.read"],
      roles: ["Super_Administrador", "Usuario"],
    },
    {
      method: "POST",
      url: "/api/records",
      kind: "write" as const,
      authenticated: true,
      permissions: ["records.write"],
      roles: ["Super_Administrador"],
    },
    {
      method: "PUT",
      url: "/api/users/:id",
      kind: "write" as const,
      authenticated: true,
      permissions: ["users.write"],
      roles: ["Super_Administrador"],
      note: "o el propio usuario (solo su contraseña)",
    },
  ],
  totalPermissions: permissions.length,
  onToggleCategory: () => undefined,
  onJumpToPermission: () => undefined,
  simulatorRoleKey: "Usuario",
  onSelectSimulatorRole: () => undefined,
  simulatorUsesDraft: false,
  simulation: {
    pages: [],
    readRoutes: [
      { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
    ],
    writeRoutes: [],
    openRoutes: [
      { method: "GET", url: "/api/health", authenticated: false, permissions: [] },
      { method: "GET", url: "/api/auth/me", authenticated: true, permissions: [] },
    ],
  },
  simulatorGrouped: [["records", permissions.filter((p) => p.key === "records.read")]] as Array<
    [string, typeof permissions]
  >,
  sodWarnings: [],
  onExportCsv: () => undefined,
  usageStaleLabels: {},
};

const meta = {
  id: "certified-features-governance-components-permission-matrix-view",
  title: "Design System/features/governance/components/Permission/Matrix/View",
  component: PermissionMatrixView,
  args: baseArgs,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Archivo certificado: src/features/governance/components/PermissionMatrixView.tsx",
      },
    },
  },
} satisfies Meta<typeof PermissionMatrixView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ReadOnly: Story = {
  args: { canManage: false },
};

export const Loading: Story = {
  args: { loading: true, matrix: null },
};

export const Error: Story = {
  args: { error: "No se pudo cargar la matriz de permisos.", matrix: null },
};

export const RoutesView: Story = {
  args: { viewMode: "routes" },
};

export const SimulateView: Story = {
  args: {
    viewMode: "simulate",
    simulatorRoleKey: "Super_Administrador",
    simulatorUsesDraft: true,
    simulatorGrouped: groupedVisible,
    simulation: {
      pages: ["pages.workerPortal"],
      readRoutes: [
        { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
      ],
      writeRoutes: [
        {
          method: "POST",
          url: "/api/records",
          authenticated: true,
          permissions: ["records.write"],
        },
        {
          method: "PUT",
          url: "/api/records/:id",
          authenticated: true,
          permissions: ["records.write"],
        },
      ],
      openRoutes: [
        { method: "GET", url: "/api/health", authenticated: false, permissions: [] },
        { method: "GET", url: "/api/auth/me", authenticated: true, permissions: [] },
      ],
    },
  },
};

export const SodDraftWarnings: Story = {
  args: {
    selectedRoleKey: "Usuario",
    draft: ["permissions.manage"],
    sodWarnings: [
      {
        id: "manage-outside-admin",
        level: "danger",
        message:
          "«Usuario» podrá modificar la matriz de permisos: se auto-gobierna y puede darse cualquier otro permiso.",
      },
      {
        id: "audit-blind-spot",
        level: "warning",
        message:
          "«Usuario» podrá cambiar usuarios/permisos sin ver la auditoría en la UI (falta «audit.read»): sus cambios quedarán registrados, pero ciegos para ese rol.",
      },
      {
        id: "no-pages",
        level: "warning",
        message:
          "«Usuario» quedará sin ninguna página (pages.*): el aterrizaje dependerá del fallback por rol.",
      },
    ],
  },
};

export const UnusedPermissions: Story = {
  args: {
    draft: ["records.read", "records.write"],
    usageStaleLabels: {
      "records.write": "Sin uso hace 120d",
      "admin.restore": "Sin uso registrado",
    },
  },
};

export const WithPendingChanges: Story = {
  args: {
    hasChanges: true,
    selectedRoleKey: "Super_Administrador",
    draft: ["records.read", "admin.restore", "permissions.manage"],
    diff: { added: [], removed: ["records.write"] },
    diffDetails: {
      added: [],
      removed: [
        { key: "records.write", description: "Crear, editar y eliminar jornadas", routeCount: 3 },
      ],
    },
    confirming: true,
  },
};
