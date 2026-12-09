import React from "react";
import Button from "../../../components/ui/Button";
import Checkbox from "../../../components/ui/Checkbox";
import Badge from "../../../components/ui/Badge";
import Card from "../../../components/ui/Card";
import Input from "../../../components/ui/Input";
import LoadingSpinner from "../../../components/ui/LoadingSpinner";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";
import EmptyState from "../../../components/ui/EmptyState";
import type {
  PermissionMatrixData,
  PermissionRouteEntry,
} from "../../../services/permissionMatrixService";
import type {
  AccessSimulation,
  PermissionDiffDetail,
  PermissionFilter,
  PermissionMeta,
  PermissionRouteRow,
  PermissionViewMode,
  SodWarning,
} from "../hooks/usePermissionMatrixController";
import { routeKind } from "../hooks/usePermissionMatrixController";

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
  diffDetails: { added: PermissionDiffDetail[]; removed: PermissionDiffDetail[] };
  query: string;
  onQueryChange: (value: string) => void;
  filter: PermissionFilter;
  onFilterChange: (filter: PermissionFilter) => void;
  viewMode: PermissionViewMode;
  onViewModeChange: (mode: PermissionViewMode) => void;
  routeQuery: string;
  onRouteQueryChange: (value: string) => void;
  groupedVisible: Array<[string, PermissionMeta[]]>;
  categoryCounts: Record<string, { active: number; total: number }>;
  routesByPermission: Record<string, PermissionRouteEntry[]>;
  permissionKinds: Record<string, { read: boolean; write: boolean }>;
  routeRows: PermissionRouteRow[];
  totalPermissions: number;
  onToggleCategory: (category: string, enabled: boolean) => void;
  onJumpToPermission: (key: string) => void;
  simulatorRoleKey: string | null;
  onSelectSimulatorRole: (roleKey: string) => void;
  simulatorUsesDraft: boolean;
  simulation: AccessSimulation;
  simulatorGrouped: Array<[string, PermissionMeta[]]>;
  sodWarnings: SodWarning[];
  onExportCsv: () => void;
  usageStaleLabels: Record<string, string>;
}

const FILTERS: Array<{ id: PermissionFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "read", label: "Lectura" },
  { id: "write", label: "Escritura" },
  { id: "sensitive", label: "Sensibles (MFA)" },
  { id: "unused", label: "Sin uso (+90d)" },
];

const SodWarningsList: React.FC<{ warnings: SodWarning[] }> = ({ warnings }) => {
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-2" role="alert">
      <p className="text-xs font-bold uppercase tracking-wide text-token-text-secondary">
        Separación de funciones: revisar antes de guardar
      </p>
      <ul className="space-y-1.5">
        {warnings.map((warning) => (
          <li key={warning.id} className="flex items-start gap-2 text-sm text-token-text-primary">
            <Badge variant={warning.level === "danger" ? "danger" : "warning"}>
              {warning.level === "danger" ? "Atención" : "Revisar"}
            </Badge>
            <span>{warning.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const diffDetailLine = (detail: PermissionDiffDetail) => (
  <li key={detail.key}>
    <strong>{detail.description}</strong> <code className="text-xs">{detail.key}</code>
    <span className="text-token-text-secondary"> ({detail.routeCount} rutas)</span>
  </li>
);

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
  diffDetails,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  viewMode,
  onViewModeChange,
  routeQuery,
  onRouteQueryChange,
  groupedVisible,
  categoryCounts,
  routesByPermission,
  permissionKinds,
  routeRows,
  totalPermissions,
  onToggleCategory,
  onJumpToPermission,
  simulatorRoleKey,
  onSelectSimulatorRole,
  simulatorUsesDraft,
  simulation,
  simulatorGrouped,
  sodWarnings,
  onExportCsv,
  usageStaleLabels,
}) => {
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

  const addedKeys = new Set(diffDetails.added.map((detail) => detail.key));
  const removedKeys = new Set(diffDetails.removed.map((detail) => detail.key));
  const roles = matrix.roles;
  const selectedRole = roles.find((role) => role.key === selectedRoleKey);
  const simulatorRole = roles.find((role) => role.key === simulatorRoleKey);
  const simulatorPermissionCount = simulatorGrouped.reduce(
    (accumulator, [, list]) => accumulator + list.length,
    0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-token-text-secondary">
          Rol
        </span>
        {roles.map((role) => (
          <Button
            key={role.key}
            type="button"
            variant={role.key === selectedRoleKey ? "primary" : "secondary"}
            size="sm"
            onClick={() => onSelectRole(role.key)}
          >
            {role.name} · {role.permissions.length}/{totalPermissions}
          </Button>
        ))}
        <Badge variant="neutral">
          {matrix.source === "db" ? "Datos desde BD" : "Datos desde código (BD vacía)"}
        </Badge>
        <span className="ml-auto flex gap-2">
          <Button
            type="button"
            variant={viewMode === "matrix" ? "primary" : "secondary"}
            size="sm"
            onClick={() => onViewModeChange("matrix")}
          >
            Matriz
          </Button>
          <Button
            type="button"
            variant={viewMode === "routes" ? "primary" : "secondary"}
            size="sm"
            onClick={() => onViewModeChange("routes")}
          >
            Rutas
          </Button>
          <Button
            type="button"
            variant={viewMode === "simulate" ? "primary" : "secondary"}
            size="sm"
            onClick={() => onViewModeChange("simulate")}
          >
            Simulador
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onExportCsv}>
            Exportar CSV
          </Button>
        </span>
      </div>

      {!canManage && (
        <p className="text-sm text-token-text-secondary">
          Solo lectura: tu usuario no tiene <code>permissions.manage</code>.
        </p>
      )}

      {viewMode === "simulate" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-token-text-secondary">
              Simular rol
            </span>
            {roles.map((role) => (
              <Button
                key={role.key}
                type="button"
                variant={role.key === simulatorRoleKey ? "primary" : "secondary"}
                size="sm"
                onClick={() => onSelectSimulatorRole(role.key)}
              >
                {role.name}
              </Button>
            ))}
            {simulatorUsesDraft && <Badge variant="warning">Refleja el borrador sin guardar</Badge>}
          </div>

          <Card className="space-y-2 p-4">
            <p className="text-sm text-token-text-primary">
              <strong>{simulatorRole?.name ?? "—"}</strong> puede acceder a{" "}
              <strong>{simulatorPermissionCount}</strong> permisos,{" "}
              <strong>{simulation.readRoutes.length}</strong> rutas de lectura y{" "}
              <strong>{simulation.writeRoutes.length}</strong> de escritura.
            </p>
            <p className="text-xs text-token-text-secondary">
              Páginas:{" "}
              {simulation.pages.length > 0 ? (
                simulation.pages.map((page) => (
                  <Badge key={page} variant="neutral">
                    {page}
                  </Badge>
                ))
              ) : (
                <span>ninguna</span>
              )}
            </p>
          </Card>

          {simulatorGrouped.length === 0 ? (
            <EmptyState
              title="Sin permisos efectivos"
              description="El rol simulado no tiene permisos asignados."
            />
          ) : (
            simulatorGrouped.map(([category, list]) => (
              <Card key={category} className="space-y-2 p-4">
                <h3 className="text-sm font-bold uppercase tracking-wide text-token-text-primary">
                  {category}
                </h3>
                <ul className="flex flex-wrap gap-1.5">
                  {list.map((permission) => (
                    <li key={permission.key}>
                      <Badge variant="neutral">
                        {permission.description} <code>{permission.key}</code>
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}

          <Card className="divide-y divide-token-border-subtle px-4">
            <p className="py-3 text-xs font-bold uppercase tracking-wide text-token-text-secondary">
              Rutas accesibles ({simulation.readRoutes.length + simulation.writeRoutes.length})
            </p>
            <div className="max-h-80 divide-y divide-token-border-subtle overflow-y-auto">
              {[...simulation.readRoutes, ...simulation.writeRoutes].map((route) => (
                <div
                  key={`${route.method} ${route.url}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                >
                  <Badge variant={routeKind(route.method) === "read" ? "neutral" : "warning"}>
                    {routeKind(route.method) === "read" ? "VER" : "ESCRIBIR"} · {route.method}
                  </Badge>
                  <code className="text-xs font-semibold text-token-text-primary">{route.url}</code>
                  <span className="text-xs text-token-text-secondary">
                    {route.permissions.join(", ")}
                  </span>
                </div>
              ))}
              {simulation.readRoutes.length + simulation.writeRoutes.length === 0 && (
                <p className="py-3 text-sm text-token-text-secondary">Sin rutas por permiso.</p>
              )}
            </div>
            <p className="py-3 text-xs text-token-text-secondary">
              Además, {simulation.openRoutes.length} rutas sin permiso declarado (públicas o solo
              autenticado) son accesibles para cualquier usuario con sesión.
            </p>
          </Card>
        </div>
      ) : viewMode === "routes" ? (
        <div className="space-y-4">
          <div className="max-w-md">
            <Input
              placeholder="Buscar por ruta, método, permiso o rol…"
              aria-label="Buscar rutas"
              value={routeQuery}
              onChange={(event) => onRouteQueryChange(event.target.value)}
            />
          </div>
          {routeRows.length === 0 ? (
            <EmptyState
              title="Sin rutas coincidentes"
              description="Prueba con otro término de búsqueda."
            />
          ) : (
            <Card className="divide-y divide-token-border-subtle px-4">
              {routeRows.map((row) => (
                <div
                  key={`${row.method} ${row.url}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
                >
                  <Badge variant={row.kind === "read" ? "neutral" : "warning"}>
                    {row.kind === "read" ? "VER" : "ESCRIBIR"} · {row.method}
                  </Badge>
                  <code className="text-xs font-semibold text-token-text-primary">{row.url}</code>
                  <span className="text-xs text-token-text-secondary">
                    {row.permissions.length === 0 ? (
                      row.authenticated ? (
                        "Solo autenticado"
                      ) : (
                        "Pública"
                      )
                    ) : (
                      <>
                        {row.permissions.length > 1 ? "Alguno de: " : "Permiso: "}
                        {row.permissions.map((permission) => (
                          <Button
                            key={permission}
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onJumpToPermission(permission)}
                          >
                            <code>{permission}</code>
                          </Button>
                        ))}
                      </>
                    )}
                  </span>
                  {row.note && (
                    <span className="text-xs text-token-text-secondary">
                      Condicional: {row.note}
                    </span>
                  )}
                  <span className="ml-auto text-xs text-token-text-secondary">
                    {row.roles.length > 0 ? row.roles.join(", ") : "sin roles habilitados"}
                  </span>
                </div>
              ))}
            </Card>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-52 flex-1">
              <Input
                placeholder="Buscar por descripción, clave o ruta…"
                aria-label="Buscar permisos"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
              />
            </div>
            {FILTERS.map((item) => (
              <Button
                key={item.id}
                type="button"
                variant={filter === item.id ? "primary" : "secondary"}
                size="sm"
                onClick={() => onFilterChange(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {groupedVisible.length === 0 ? (
            <EmptyState
              title="Sin coincidencias"
              description="Ningún permiso coincide con la búsqueda y el filtro actuales."
            />
          ) : (
            groupedVisible.map(([category, permissions]) => {
              const counts = categoryCounts[category] ?? { active: 0, total: permissions.length };
              return (
                <Card key={category} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-token-text-primary">
                      {category}
                    </h3>
                    <span className="text-xs text-token-text-secondary">
                      {counts.active}/{counts.total} activos en el borrador
                    </span>
                    {canManage && (
                      <span className="ml-auto flex gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={saving}
                          onClick={() => onToggleCategory(category, true)}
                        >
                          Marcar todo
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={saving}
                          onClick={() => onToggleCategory(category, false)}
                        >
                          Quitar todo
                        </Button>
                      </span>
                    )}
                  </div>
                  <ul className="grid gap-2 md:grid-cols-2">
                    {permissions.map((permission) => {
                      const routes = routesByPermission[permission.key] ?? [];
                      const kinds = permissionKinds[permission.key];
                      return (
                        <li key={permission.key} className="flex items-start gap-2">
                          <Checkbox
                            aria-label={permission.description}
                            checked={draft.includes(permission.key)}
                            disabled={!canManage || saving}
                            onChange={(event) =>
                              onTogglePermission(permission.key, event.target.checked)
                            }
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-token-text-primary">
                                {permission.description}
                              </span>
                              {addedKeys.has(permission.key) && (
                                <Badge variant="success">se agrega</Badge>
                              )}
                              {removedKeys.has(permission.key) && (
                                <Badge variant="danger">se quita</Badge>
                              )}
                              {permission.requiresMfa && (
                                <Badge variant="warning">requiere MFA</Badge>
                              )}
                              {usageStaleLabels[permission.key] && (
                                <Badge variant="danger">{usageStaleLabels[permission.key]}</Badge>
                              )}
                              {kinds?.read && <Badge variant="neutral">lectura</Badge>}
                              {kinds?.write && <Badge variant="neutral">escritura</Badge>}
                            </span>
                            <code className="block text-xs text-token-text-secondary">
                              {permission.key}
                            </code>
                            {permission.usage?.lastUsedAt && (
                              <span className="block text-xs text-token-text-secondary">
                                Último uso:{" "}
                                {new Date(permission.usage.lastUsedAt).toLocaleDateString("es-CL")}{" "}
                                · {permission.usage.useCount} veces
                              </span>
                            )}
                            {routes.length > 0 && (
                              <details>
                                <summary className="cursor-pointer text-xs text-token-text-secondary">
                                  {routes.length} ruta{routes.length === 1 ? "" : "s"}
                                </summary>
                                <ul className="mt-1 space-y-0.5">
                                  {routes.map((route) => (
                                    <li key={`${route.method} ${route.url}`}>
                                      <code className="text-xs text-token-text-secondary">
                                        {route.method} {route.url}
                                      </code>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              );
            })
          )}

          {canManage && <SodWarningsList warnings={sodWarnings} />}

          {canManage && (
            <div className="sticky bottom-0 border-t border-token-border-subtle bg-token-surface-card py-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="primary"
                  onClick={onRequestSave}
                  disabled={!hasChanges || saving}
                >
                  {saving ? "Guardando…" : "Guardar cambios del rol"}
                </Button>
                {hasChanges && selectedRole && (
                  <span className="text-sm text-token-text-secondary">
                    {diffDetails.added.length} por agregar · {diffDetails.removed.length} por quitar
                    en {selectedRole.name}
                  </span>
                )}
              </div>
            </div>
          )}
        </>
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
          <div className="space-y-3 text-sm">
            <p>
              Se actualizará el rol <strong>{selectedRoleKey}</strong> en la matriz efectiva. El
              cambio rige de inmediato para los usuarios del rol, sin re-login.
            </p>
            <SodWarningsList warnings={sodWarnings} />
            {diffDetails.added.length > 0 && (
              <div>
                <p>
                  <strong>Se agregan ({diffDetails.added.length}):</strong>
                </p>
                <ul className="list-inside list-disc">{diffDetails.added.map(diffDetailLine)}</ul>
              </div>
            )}
            {diffDetails.removed.length > 0 && (
              <div>
                <p>
                  <strong>Se quitan ({diffDetails.removed.length}):</strong>
                </p>
                <ul className="list-inside list-disc">{diffDetails.removed.map(diffDetailLine)}</ul>
              </div>
            )}
          </div>
        }
      />
    </div>
  );
};

export default PermissionMatrixView;
