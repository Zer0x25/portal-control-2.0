import { useCallback, useEffect, useMemo, useState } from "react";
import {
  permissionMatrixService,
  type PermissionMatrixData,
} from "../../../services/permissionMatrixService";
import { useToasts } from "../../../hooks/useToasts";
import { logger } from "../../../utils/logger";

export interface PermissionDiff {
  added: string[];
  removed: string[];
}

export const usePermissionMatrixController = () => {
  const { addToast } = useToasts();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matrix, setMatrix] = useState<PermissionMatrixData | null>(null);
  const [selectedRoleKey, setSelectedRoleKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const selectedRole = useMemo(
    () => matrix?.roles.find((role) => role.key === selectedRoleKey) ?? null,
    [matrix, selectedRoleKey],
  );

  const diff: PermissionDiff = useMemo(() => {
    if (!selectedRole) return { added: [], removed: [] };
    return {
      added: draft.filter((key) => !selectedRole.permissions.includes(key)),
      removed: selectedRole.permissions.filter((key) => !draft.includes(key)),
    };
  }, [draft, selectedRole]);

  const hasChanges = diff.added.length > 0 || diff.removed.length > 0;

  const fetchMatrix = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await permissionMatrixService.getMatrix();
      setMatrix(data);
      setSelectedRoleKey((current) =>
        current && data.roles.some((role) => role.key === current)
          ? current
          : (data.roles[0]?.key ?? null),
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "No se pudo cargar la matriz de permisos.";
      setError(message);
      addToast(message, "error");
      logger.error("Error fetching permission matrix:", err);
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void fetchMatrix();
  }, [fetchMatrix]);

  useEffect(() => {
    if (selectedRole) setDraft([...selectedRole.permissions]);
  }, [selectedRoleKey, selectedRole]);

  const togglePermission = useCallback((key: string, checked: boolean) => {
    setDraft((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key),
    );
  }, []);

  const requestSave = useCallback(() => {
    if (hasChanges) setConfirming(true);
  }, [hasChanges]);

  const confirmSave = useCallback(async () => {
    if (!selectedRoleKey) return;
    setSaving(true);
    try {
      const result = await permissionMatrixService.updateRolePermissions(selectedRoleKey, draft);
      addToast(
        `Permisos de ${selectedRoleKey} actualizados (+${result.added.length} −${result.removed.length}).`,
        "success",
      );
      setConfirming(false);
      await fetchMatrix();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "No se pudo actualizar la matriz de permisos.";
      addToast(message, "error");
      logger.error("Error updating permission matrix:", err);
    } finally {
      setSaving(false);
    }
  }, [addToast, draft, fetchMatrix, selectedRoleKey]);

  return {
    loading,
    saving,
    error,
    matrix,
    selectedRoleKey,
    setSelectedRoleKey,
    selectedRole,
    draft,
    diff,
    hasChanges,
    confirming,
    setConfirming,
    togglePermission,
    requestSave,
    confirmSave,
    fetchMatrix,
  };
};
