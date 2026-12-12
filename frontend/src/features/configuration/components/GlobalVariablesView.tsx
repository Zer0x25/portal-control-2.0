import React, { useEffect } from "react";
import { useLocation } from "react-router";
import GlobalVariablesManager from "../containers/GlobalVariablesManager.container";
import { ShieldIcon } from "../../../components/ui/icons/index";

/** Sección de destino cuando se llega desde "Administrar destinatarios" (spec 151 AC5). */
export const EMAIL_ALERTS_SECTION_ID = "alertas-email";

/**
 * Al montar con `state.focusSection` (navegación desde el Centro de Correos),
 * desplaza el foco a esa sección de Variables.
 */
const useFocusSectionFromState = () => {
  const location = useLocation();
  const focusSection = (location.state as { focusSection?: string } | null)?.focusSection;

  useEffect(() => {
    if (!focusSection) return;
    const element = document.getElementById(focusSection);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "start" });
    element.focus({ preventScroll: true });
  }, [focusSection]);
};

const GlobalVariablesView: React.FC = () => {
  useFocusSectionFromState();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 mb-4">
        <h3 className="text-[11px] font-bold text-token-text-primary uppercase tracking-[0.2em] flex items-center gap-2">
          <ShieldIcon className="w-4 h-4 text-(--sidebar-text-active)" />
          Variables Globales de Negocio
        </h3>
      </div>
      <GlobalVariablesManager />
    </div>
  );
};

export default GlobalVariablesView;
