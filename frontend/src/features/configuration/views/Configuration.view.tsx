import React, { Suspense } from "react";
import PageHeader from "../../../components/ui/PageHeader";
import {
  ShieldIcon,
  CogIcon,
  EnvelopeIcon,
  DocumentArrowDownIcon,
  ActivityIcon,
  CalendarDaysIcon,
} from "../../../components/ui/icons/index";
import LazySectionFallback from "../../../components/ui/LazySectionFallback";
import Container from "../../../components/ui/Container";
import TabNav from "../../../components/ui/TabNav";
import ConfirmationModal from "../../../components/ui/ConfirmationModal";

const GlobalVariablesView = React.lazy(() => import("../components/GlobalVariablesView"));
const EmailCenterView = React.lazy(() => import("../containers/EmailCenter.container"));
const ScheduledReportsView = React.lazy(() => import("../containers/ScheduledReports.container"));
const MasterDataExportView = React.lazy(() => import("../containers/MasterDataExport.container"));

export type ConfigurationTabId = "variables" | "email" | "scheduled-reports" | "master-data";

export interface ConfigurationViewProps {
  activeTab: ConfigurationTabId;
  handleTabChange: (tabId: ConfigurationTabId) => void;
  /** Reporta reglas de correo sin guardar desde el Centro de Correos (spec 151 AC4). */
  onEmailRulesDirtyChange?: (dirty: boolean) => void;
  /** Tab destino esperando confirmación de descarte, si existe (spec 151 AC4). */
  pendingTab?: ConfigurationTabId | null;
  onConfirmDiscardTab?: () => void;
  onCancelDiscardTab?: () => void;
}

const tabs: Array<{
  id: ConfigurationTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "variables", label: "Variables Globales", icon: ShieldIcon },
  { id: "email", label: "Centro de Correos", icon: EnvelopeIcon },
  { id: "scheduled-reports", label: "Reportes Programados", icon: CalendarDaysIcon },
  { id: "master-data", label: "Exportación de Datos", icon: DocumentArrowDownIcon },
];

/* UI-PROTECTED: EDIT ONLY WITH HUMAN APPROVAL
   Presentational layer for Configuration feature.
*/
export const ConfigurationView: React.FC<ConfigurationViewProps> = ({
  activeTab,
  handleTabChange,
  onEmailRulesDirtyChange,
  pendingTab = null,
  onConfirmDiscardTab,
  onCancelDiscardTab,
}) => {
  return (
    <Container noPadding data-ui-protected className="space-y-6 animate-in fade-in duration-500">
      <PageHeader
        eyebrow="Sistema de Operaciones"
        eyebrowIcon={<ActivityIcon className="w-3.5 h-3.5" />}
        icon={<CogIcon className="w-4 h-4" />}
        title="Control de Sistema"
        subtitle="Configuración centralizada de variables, comunicaciones y exportación estratégica"
      />

      <TabNav
        variant="underline"
        ariaLabel="Secciones de configuración"
        testId="config-tabs"
        tabTestIdPrefix="config-tab"
        tabs={tabs.map((tab) => {
          const Icon = tab.icon;
          return {
            id: tab.id,
            label: tab.label,
            icon: <Icon className="w-4 h-4" />,
          };
        })}
        activeTab={activeTab}
        onTabChange={handleTabChange}
      />

      <div className="relative">
        <div className="bg-token-surface-card border border-token-border-technical rounded-sm p-6 md:p-8 min-h-[65vh] shadow-sm">
          <div key={activeTab} className="animate-in fade-in slide-in-from-top-2">
            <Suspense fallback={<LazySectionFallback rows={5} className="py-6" />}>
              {activeTab === "variables" && <GlobalVariablesView />}
              {activeTab === "email" && (
                <EmailCenterView onRulesDirtyChange={onEmailRulesDirtyChange} />
              )}
              {activeTab === "scheduled-reports" && <ScheduledReportsView />}
              {activeTab === "master-data" && <MasterDataExportView />}
            </Suspense>
          </div>
        </div>
      </div>

      <ConfirmationModal
        isOpen={pendingTab !== null}
        onClose={() => onCancelDiscardTab?.()}
        onConfirm={() => onConfirmDiscardTab?.()}
        title="Cambios sin guardar"
        message="Tienes configuraciones de alerta sin guardar en el Centro de Correos. Si cambias de sección, esos cambios se perderán."
        confirmText="Descartar y cambiar"
        cancelText="Seguir editando"
        confirmVariant="danger"
      />
    </Container>
  );
};
