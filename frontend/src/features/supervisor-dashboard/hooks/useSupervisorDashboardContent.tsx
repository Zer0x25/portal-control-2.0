import React from "react";
import OverviewTab from "../components/OverviewTab";
import { withSupervisorDashboardLazy } from "../components/withSupervisorDashboardLazy";
import { SupervisorActiveTab } from "./useSupervisorDashboardTabs";

const KpisTab = withSupervisorDashboardLazy(() => import("../components/KpisTab"));
const ReportsTab = withSupervisorDashboardLazy(() => import("../components/ReportsTab"));
const RequestsTab = withSupervisorDashboardLazy(
  () => import("../containers/RequestsTab.container"),
);
const AccountingClosureTab = withSupervisorDashboardLazy(
  () => import("../components/AccountingClosureTab"),
);
const AnalyticsTab = withSupervisorDashboardLazy(() => import("../components/AnalyticsTab"));
const ReviewInboxTab = withSupervisorDashboardLazy(() => import("../components/ReviewInboxTab"));

/**
 * Hook para manejar el rendering condicional del contenido del supervisor dashboard
 */
export const useSupervisorDashboardContent = (activeTab: SupervisorActiveTab) => {
  const renderContent = () => {
    switch (activeTab) {
      case "dashboard":
        return <OverviewTab />;
      case "kpis":
        return <KpisTab />;
      case "reports":
        return <ReportsTab />;
      case "employees":
        return <RequestsTab />;
      case "reviews":
        return <ReviewInboxTab />;
      case "shifts":
        return <AccountingClosureTab />;
      case "analytics":
        return <AnalyticsTab />;
      default:
        return null;
    }
  };

  return { renderContent };
};
