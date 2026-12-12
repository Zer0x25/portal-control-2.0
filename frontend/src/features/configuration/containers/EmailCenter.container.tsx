import React, { useState } from "react";
import { useNavigate } from "react-router";
import { useEmailCenterController } from "../hooks/useEmailCenterController";
import { EmailCenterView } from "../views/EmailCenter.view";
import { ROUTES } from "../../../constants";

interface EmailCenterContainerProps {
  /** Avisa cambios sin guardar en las reglas al contenedor de Configuración (spec 151 AC4). */
  onRulesDirtyChange?: (dirty: boolean) => void;
}

const EmailCenterContainer: React.FC<EmailCenterContainerProps> = ({ onRulesDirtyChange }) => {
  const logic = useEmailCenterController({ onRulesDirtyChange });
  const navigate = useNavigate();
  const [isManageDiscardOpen, setIsManageDiscardOpen] = useState(false);

  // Spec 151 AC5: la administración de destinatarios vive en Variables; se
  // navega llevando el foco a esa sección (lo consume GlobalVariablesView).
  // Spec 151 AC4: ese salto tampoco puede perder reglas sin guardar en silencio.
  const navigateToRecipients = () => {
    navigate(`${ROUTES.CONFIGURATION}?tab=variables`, {
      state: { focusSection: "alertas-email" },
    });
  };

  const handleManageRecipients = () => {
    if (logic.rulesDirty) {
      setIsManageDiscardOpen(true);
      return;
    }
    navigateToRecipients();
  };

  return (
    <EmailCenterView
      {...logic}
      onManageRecipients={handleManageRecipients}
      isManageDiscardOpen={isManageDiscardOpen}
      onConfirmManageDiscard={() => {
        setIsManageDiscardOpen(false);
        navigateToRecipients();
      }}
      onCancelManageDiscard={() => setIsManageDiscardOpen(false)}
    />
  );
};

export default EmailCenterContainer;
