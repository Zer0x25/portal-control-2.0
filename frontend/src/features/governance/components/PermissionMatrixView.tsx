import React, { useMemo } from "react";
import Button from "../../../components/ui/Button";
import Checkbox from "../../../components/ui/Checkbox";
import Badge from "../../../components/ui/Badge";
import Card from "../../../components/ui/Card";
import LoadingSpinner from "../../../components/ui/LoadingSpinner";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";
import EmptyState from "../../../components/ui/EmptyState";
import type { PermissionMatrixData } from "../../../services/permissionMatrixService";

export interface PermissionMatrixViewProps {
  loading: boolean;
  error: string | null;
  matrix: PermissionMatrixData | null;
  selectedRoleKey: string | null;
  onSelectRole: (roleKey: string) => void;
  draft: string[];
  onTogglePermission: (key: string, checked: boolean) => void;
  onRequestSave: () => void;
  canManage: boolean;
  saving: boolean;
  hasChanges: boolean;
  confirming: boolean;
  onConfirmSave: () => void;
  onCancelSave: () => void;
  diff: { added: string[]; removed: string[] };
}

const PermissionMatrixView: React.FC<PermissionMatrixViewProps> = ({
  loading,
  error,
  matrix,
  selectedRoleKey,
  onSelectRole,
  draft,
  onTogglePermission,
  onRequestSave,
  canManage,
  saving,
  hasChanges,
  confirming,
  onConfirmSave,
  onCancelSave,
  diff,
}) => {
  const grouped = useMemo(() => {
    const byCategory = new Map<string, PermissionMatrixData["permissions"]>();
    for (const permission of matrix?.permissions ?? []) {
      const list = byCategory.get(permission.category) ?? [];
      list.push(permission);
      byCategory.set(permission.category, list);
    }
    return [...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [matrix]);

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <LoadingSpinner />
      </div>
    );
  }

  if (error) {
    return <p className="py-8 text-center text-token-status-error">{error}</p>;
  }

  if (!matrix || matrix.roles.length === 0) {
    return <EmptyState title="Sin matriz disponible" description="No hay roles configurados." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-token-text-secondary">
          Rol
        </span>
        {matrix.roles.map((role) => (
          <Button
            key={role.key}
            type="button"
            variant={role.key === selectedRoleKey ? "primary" : "secondary"}
            size="sm"
            onClick={() => onSelectRole(role.key)}
          >
            {role.name}
          </Button>
        ))}
        <Badge variant="neutral">fuente: {matrix.source}</Badge>
      </div>

      {!canManage && (
        <p className="text-sm text-token-text-secondary">
          Solo lectura: tu usuario no tiene <code>permissions.manage</code>.
        </p>
      )}

      {grouped.map(([category, permissions]) => (
        <Card key={category} className="space-y-3 p-4">
          <h3 className="text-sm font-bold uppercase tracking-wide text-token-text-primary">
            {category}
          </h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {permissions.map((permission) => (
              <li key={permission.key} className="flex items-start gap-2">
                <Checkbox
                  aria-label={permission.key}
                  checked={draft.includes(permission.key)}
                  disabled={!canManage || saving}
                  onChange={(event) => onTogglePermission(permission.key, event.target.checked)}
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <code className="text-xs font-semibold text-token-text-primary">
                      {permission.key}
                    </code>
                    {permission.requiresMfa && <Badge variant="warning">requiere MFA</Badge>}
                  </span>
                  <span className="block text-xs text-token-text-secondary">
                    {permission.description}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {canManage && (
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="primary"
            onClick={onRequestSave}
            disabled={!hasChanges || saving}
          >
            {saving ? "Guardando…" : "Guardar cambios del rol"}
          </Button>
          {hasChanges && (
            <span className="text-sm text-token-text-secondary">
              Hay cambios sin guardar en este rol.
            </span>
          )}
        </div>
      )}

      <ConfirmationModal
        isOpen={confirming}
        onClose={onCancelSave}
        onConfirm={onConfirmSave}
        title="Confirmar cambio de permisos"
        confirmText="Aplicar cambios"
        cancelText="Cancelar"
        confirmVariant="danger"
        message={
          <div className="space-y-2 text-sm">
            <p>
              Se actualizará el rol <strong>{selectedRoleKey}</strong> en la matriz efectiva. El
              cambio rige de inmediato para los usuarios del rol, sin re-login.
            </p>
            {diff.added.length > 0 && (
              <p>
                <strong>Se agregan:</strong> {diff.added.join(", ")}
              </p>
            )}
            {diff.removed.length > 0 && (
              <p>
                <strong>Se quitan:</strong> {diff.removed.join(", ")}
              </p>
            )}
          </div>
        }
      />
    </div>
  );
};

export default PermissionMatrixView;
