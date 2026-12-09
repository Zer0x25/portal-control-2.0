import React from "react";
import PermissionMatrixView from "../components/PermissionMatrixView";
import { usePermissionMatrixController } from "../hooks/usePermissionMatrixController";
import { useAuth } from "../../../hooks/useAuth";
import { hasPermission } from "../../../utils/permissions";

export const PermissionMatrixContainer: React.FC = () => {
  const { currentUser } = useAuth();
  const canManage = hasPermission(currentUser, "permissions.manage");
  const logic = usePermissionMatrixController();

  return (
    <PermissionMatrixView
      loading={logic.loading}
      error={logic.error}
      matrix={logic.matrix}
      selectedRoleKey={logic.selectedRoleKey}
      onSelectRole={logic.setSelectedRoleKey}
      draft={logic.draft}
      onTogglePermission={logic.togglePermission}
      onRequestSave={logic.requestSave}
      canManage={canManage}
      saving={logic.saving}
      hasChanges={logic.hasChanges}
      confirming={logic.confirming}
      onConfirmSave={logic.confirmSave}
      onCancelSave={() => logic.setConfirming(false)}
      diff={logic.diff}
    />
  );
};
