import { DailyReportItem, ReportStat } from "./reports";
import { KpiDetails, ReportStatKpis } from "./kpi";
import { ClockingStatus } from "./ui";
import { Employee } from "./user";
import { DailyTimeRecord, TimeRecordStatus } from "./time";
import { Justification } from "./scheduling";
import { TeamStatus } from "./dashboard";

export interface KpiWorkerEmployeeRef {
  id: string;
}

export interface KpiWorkerFilters {
  employees: KpiWorkerEmployeeRef[];
  startDate: string;
  endDate: string;
}

export interface KpiWorkerPayload {
  filters: KpiWorkerFilters;
}

export interface KpiWorkerResult {
  kpis: ReportStatKpis;
  kpiDetails: KpiDetails;
}

export interface EmployeeWithClockingStatus {
  employee: Employee;
  status: ClockingStatus;
}

export interface DashboardOverviewResponse {
  dailyAttendanceRatio?: number;
  activeShifts?: number;
  pendingLeaves?: number;
  alerts?: string[];
  employeeStatuses?: EmployeeWithClockingStatus[];
  teamStatus?: TeamStatus;
  unscheduledPresent?: DailyTimeRecord[];
}

/** Entrada del detalle de anomalías: registro almacenado o virtual MISSING-*. */
export interface TeamAnomalyRecord extends Partial<DailyTimeRecord> {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  status: TimeRecordStatus;
  justification?: Justification | null;
}

export interface TeamAnomaliesResponse {
  count: number;
  anomalies: TeamAnomalyRecord[];
  timestamp: string;
}

export interface DetailedReportRequest {
  startDate: string;
  endDate: string;
  employeeIds?: string[];
  area?: string;
  workdayType?: string;
}

export interface DetailedReportResponse {
  summary: ReportStat[];
  details: Record<string, DailyReportItem[]>;
}

export interface OperationalCount {
  key: string;
  count: number;
}

/** Respuesta de POST /api/kpis/operational (spec 147). */
export interface OperationalKpisResponse {
  period: { startDate: string; endDate: string };
  punchRejections: { total: number; byReason: OperationalCount[] };
  longOpenShifts: {
    thresholdHours: number;
    count: number;
    examples: Array<{
      employeeId: string;
      employeeName: string;
      date: string;
      entrada: string;
      openHours: number;
    }>;
  };
  multiTramoDays: {
    count: number;
    examples: Array<{
      employeeId: string;
      employeeName: string;
      date: string;
      records: number;
    }>;
  };
  absencesByKind: OperationalCount[];
  reviewReasons: OperationalCount[];
}

export interface DailyPlanningSummaryResponse {
  date: string;
  stats: Record<string, unknown>;
}
