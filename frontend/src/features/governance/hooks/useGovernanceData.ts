import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "../../../hooks/useAuth";
import { ROLES } from "../../../utils/mappings";
import { hasPermission } from "../../../utils/permissions";

export type GovernanceTabId =
  "integrity" | "security" | "audit" | "system" | "health" | "permissions";

interface UseGovernanceDataParams {
  defaultTab?: GovernanceTabId;
}

const ALL_TABS: GovernanceTabId[] = ["integrity", "security", "audit", "system", "health"];
const LIMITED_GOVERNANCE_TABS: GovernanceTabId[] = ["integrity", "audit", "health"];

const isAllowedGovernanceTab = (
  value: string | null,
  allowedTabs: GovernanceTabId[],
): value is GovernanceTabId => {
  return value !== null && allowedTabs.includes(value as GovernanceTabId);
};

export const useGovernanceData = ({ defaultTab = "integrity" }: UseGovernanceDataParams = {}) => {
  const { currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");

  const currentRole = currentUser?.role;
  const currentPermissions = currentUser?.permissions;
  const allowedTabs = useMemo<GovernanceTabId[]>(() => {
    const base = currentRole === ROLES.ADMIN ? ALL_TABS : LIMITED_GOVERNANCE_TABS;
    // La matriz RBAC solo se expone a quien puede administrarla (spec 124).
    const subject = { role: currentRole ?? "Usuario", permissions: currentPermissions };
    return hasPermission(subject, "permissions.manage") ? [...base, "permissions"] : base;
  }, [currentRole, currentPermissions]);

  const fallbackTab: GovernanceTabId = allowedTabs.includes(defaultTab) ? defaultTab : "integrity";

  const [activeTab, setActiveTab] = useState<GovernanceTabId>(
    isAllowedGovernanceTab(tabParam, allowedTabs) ? tabParam : fallbackTab,
  );

  useEffect(() => {
    if (isAllowedGovernanceTab(tabParam, allowedTabs)) {
      setActiveTab(tabParam);
      return;
    }

    setActiveTab(fallbackTab);
    if (tabParam !== null) {
      setSearchParams({ tab: fallbackTab }, { replace: true });
    }
  }, [tabParam, allowedTabs, fallbackTab, setSearchParams]);

  const handleTabChange = (tabId: GovernanceTabId) => {
    if (!allowedTabs.includes(tabId)) return;
    setActiveTab(tabId);
    setSearchParams({ tab: tabId });
  };

  return {
    activeTab,
    allowedTabs,
    handleTabChange,
  };
};
