import {
  DashboardOverviewResponse,
  DailyPlanningSummaryResponse,
  DetailedReportRequest,
  DetailedReportResponse,
  KpiWorkerPayload,
  KpiWorkerResult,
  OperationalKpisResponse,
  TeamAnomaliesResponse,
} from "../types";
import { apiClient, request as apiRequest, type BinaryResponse } from "./apiClient";
import { logger } from "../utils/logger";

// Simplified signature delegating to backend
export const runKpiCalculation = async (payload: KpiWorkerPayload): Promise<KpiWorkerResult> => {
  try {
    const { filters } = payload;
    const employeeIds = filters.employees.map((employee) => employee.id);

    return await apiRequest<KpiWorkerResult>({
      method: "POST",
      url: "/api/kpis/summary",
      body: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        employeeIds: employeeIds,
      },
    });
  } catch (error) {
    logger.error("Error fetching KPI summary from backend:", error);
    throw error;
  }
};

export const getDashboardOverview = async (): Promise<DashboardOverviewResponse> => {
  try {
    const result = await apiRequest<Partial<DashboardOverviewResponse>>({
      method: "GET",
      url: "/api/kpis/overview",
    });

    return {
      alerts: result.alerts ?? [],
      activeShifts: result.activeShifts ?? 0,
      dailyAttendanceRatio: result.dailyAttendanceRatio ?? 0,
      employeeStatuses: result.employeeStatuses ?? [],
      pendingLeaves: result.pendingLeaves ?? 0,
      teamStatus: result.teamStatus ?? {
        present: 0,
        total: 0,
        anomaliesCount: 0,
      },
      unscheduledPresent: result.unscheduledPresent ?? [],
    };
  } catch (error) {
    logger.error("Error calling dashboard overview API:", error);
    throw error;
  }
};

/**
 * Detalle de anomalías del equipo bajo demanda (el overview solo envía el
 * conteo). Misma lógica de detección que el backend usa para el conteo.
 */
export const getTeamAnomalies = async (): Promise<TeamAnomaliesResponse> => {
  try {
    const result = await apiRequest<Partial<TeamAnomaliesResponse>>({
      method: "GET",
      url: "/api/kpis/anomalies",
    });

    return {
      count: result.count ?? 0,
      anomalies: result.anomalies ?? [],
      timestamp: result.timestamp ?? new Date().toISOString(),
    };
  } catch (error) {
    logger.error("Error calling team anomalies API:", error);
    throw error;
  }
};

export const getDetailedReport = async (
  filters: DetailedReportRequest,
): Promise<DetailedReportResponse> => {
  try {
    const result = await apiRequest<Partial<DetailedReportResponse>>({
      method: "POST",
      url: "/api/kpis/detailed-report",
      body: filters,
    });

    return {
      summary: result.summary ?? [],
      details: result.details ?? {},
    };
  } catch (error) {
    logger.error("Error fetching detailed report from backend:", error);
    throw error;
  }
};

export const getOperationalKpis = async (filters: {
  startDate: string;
  endDate: string;
}): Promise<OperationalKpisResponse> => {
  try {
    const result = await apiRequest<Partial<OperationalKpisResponse>>({
      method: "POST",
      url: "/api/kpis/operational",
      body: filters,
    });

    return {
      period: result.period ?? { startDate: filters.startDate, endDate: filters.endDate },
      punchRejections: result.punchRejections ?? { total: 0, byReason: [] },
      longOpenShifts: result.longOpenShifts ?? { thresholdHours: 14, count: 0, examples: [] },
      multiTramoDays: result.multiTramoDays ?? { count: 0, examples: [] },
      absencesByKind: result.absencesByKind ?? [],
      reviewReasons: result.reviewReasons ?? [],
    };
  } catch (error) {
    logger.error("Error calling operational KPIs API:", error);
    throw error;
  }
};

export const getDailyPlanningSummary = async (): Promise<DailyPlanningSummaryResponse> => {
  try {
    // Spec 145: el runtime emite los conteos en el top-level (DailyPlanningSummary).
    const result = await apiRequest<
      Partial<DailyPlanningSummaryResponse> & {
        onVacation?: number;
        onMedicalLeave?: number;
        onSpecialPermit?: number;
        onDayOff?: number;
        scheduled?: number;
        activeCount?: number;
      }
    >({
      method: "GET",
      url: "/api/kpis/daily-planning",
    });

    return {
      date: result.date ?? "",
      stats: result.stats ?? {
        onVacation: result.onVacation ?? 0,
        onMedicalLeave: result.onMedicalLeave ?? 0,
        onSpecialPermit: result.onSpecialPermit ?? 0,
        onDayOff: result.onDayOff ?? 0,
        scheduled: result.scheduled ?? 0,
        activeCount: result.activeCount ?? 0,
      },
    };
  } catch (error) {
    logger.error("Error calling daily planning summary API:", error);
    throw error;
  }
};

/**
 * Descarga el reporte de asistencia en PDF.
 *
 * Devuelve el binario: la descarga la dispara el hook de feature con
 * `triggerBrowserDownload` (spec 034, T8). El service no crea nodos DOM.
 */
export const downloadReportPDF = async (filters: {
  startDate: string;
  endDate: string;
  employeeId?: string;
  area?: string;
  workdayType?: string;
  mode?: "summary" | "compiled_detailed";
}): Promise<{ blob: Blob; filename: string }> => {
  try {
    const response = await apiClient.get("/api/export/report-pdf", {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        employeeId: filters.employeeId,
        area: filters.area,
        workdayType: filters.workdayType,
        mode: filters.mode,
      },
      responseType: "binary",
    });

    const binary = response as unknown as BinaryResponse;
    return {
      blob: binary.blob,
      filename:
        binary.filename ?? `Reporte_Asistencia_${filters.startDate}_al_${filters.endDate}.pdf`,
    };
  } catch (error) {
    logger.error("Error downloading PDF:", error);
    throw error;
  }
};

/**
 * Descarga el reporte de asistencia en Excel.
 *
 * Devuelve el binario: la descarga la dispara el hook de feature con
 * `triggerBrowserDownload` (spec 034, T8).
 */
export const downloadReportExcel = async (filters: {
  startDate: string;
  endDate: string;
  employeeId?: string;
  area?: string;
  workdayType?: string;
  mode?: "summary" | "compiled_detailed";
}): Promise<{ blob: Blob; filename: string }> => {
  try {
    const response = await apiClient.get("/api/export/report-excel", {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        employeeId: filters.employeeId,
        area: filters.area,
        workdayType: filters.workdayType,
        mode: filters.mode,
      },
      responseType: "binary",
    });

    const binary = response as unknown as BinaryResponse;
    return {
      blob: binary.blob,
      filename:
        binary.filename ?? `Reporte_Asistencia_${filters.startDate}_al_${filters.endDate}.xlsx`,
    };
  } catch (error) {
    logger.error("Error downloading Excel:", error);
    throw error;
  }
};
