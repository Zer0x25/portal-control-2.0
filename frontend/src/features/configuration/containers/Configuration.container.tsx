import React, { useCallback, useState } from "react";
import { ConfigTabId, useConfigurationData } from "../hooks/useConfigurationData";
import { ConfigurationView } from "../views/Configuration.view";

interface ConfigurationContainerProps {
  defaultTab?: ConfigTabId;
}

export const ConfigurationContainer: React.FC<ConfigurationContainerProps> = ({ defaultTab }) => {
  const logic = useConfigurationData({ defaultTab });

  // Spec 151 AC4: cambiar de tab con reglas de correo sin guardar pide
  // confirmación de descarte antes de navegar.
  const [emailRulesDirty, setEmailRulesDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<ConfigTabId | null>(null);

  const handleTabChange = useCallback(
    (tabId: ConfigTabId) => {
      if (tabId !== logic.activeTab && emailRulesDirty) {
        setPendingTab(tabId);
        return;
      }
      logic.handleTabChange(tabId);
    },
    [emailRulesDirty, logic],
  );

  const handleConfirmDiscardTab = useCallback(() => {
    if (!pendingTab) return;
    const target = pendingTab;
    setPendingTab(null);
    setEmailRulesDirty(false);
    logic.handleTabChange(target);
  }, [logic, pendingTab]);

  const handleCancelDiscardTab = useCallback(() => {
    setPendingTab(null);
  }, []);

  return (
    <ConfigurationView
      activeTab={logic.activeTab}
      handleTabChange={handleTabChange}
      onEmailRulesDirtyChange={setEmailRulesDirty}
      pendingTab={pendingTab}
      onConfirmDiscardTab={handleConfirmDiscardTab}
      onCancelDiscardTab={handleCancelDiscardTab}
    />
  );
};
