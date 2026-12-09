import type { Meta, StoryObj } from "@storybook/react-vite";
import PermissionMatrixView from "./PermissionMatrixView";
import type { PermissionMatrixData } from "../../../services/permissionMatrixService";

const matrix: PermissionMatrixData = {
  source: "db",
  permissions: [
    {
      key: "records.read",
      description: "Listar y consultar jornadas",
      category: "records",
      requiresMfa: false,
    },
    {
      key: "records.write",
      description: "Crear, editar y eliminar jornadas",
      category: "records",
      requiresMfa: false,
    },
    {
      key: "admin.restore",
      description: "Restaurar un respaldo",
      category: "admin",
      requiresMfa: true,
    },
    {
      key: "permissions.manage",
      description: "Modificar la matriz de permisos",
      category: "permissions",
      requiresMfa: true,
    },
  ],
  roles: [
    {
      key: "Super_Administrador",
      name: "Super_Administrador",
      permissions: ["records.read", "records.write", "admin.restore", "permissions.manage"],
    },
    { key: "Usuario", name: "Usuario", permissions: ["records.read"] },
  ],
};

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
