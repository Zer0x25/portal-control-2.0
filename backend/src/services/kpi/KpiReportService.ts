import { Employee, Prisma, TimeRecord, MonthlyEmployeeStats } from "../../generated/prisma/client";
import prisma from "../db";
import { schedulingService, SchedulingContext } from "../schedulingService";
import { KpiCache } from "./KpiCache";
import { KpiStatsService } from "./KpiStatsService";
import { KpiAggregationService } from "./KpiAggregationService";
import { KpiFormattingService } from "./KpiFormattingService";
import { mapInChunks } from "./mapInChunks";
import { KpiFilters, DashboardOverview, PeriodStats, AnomalyRecord } from "./types";
import {
  addBusinessDaysChile,
  formatDateUTCISO,
  parseDateOnlyUTC,
  toBusinessDateChile,
} from "../../utils/timeUtils";
import { toEndInclusive } from "../../utils/timePolicy";
import { deriveLegacyStatus, derivePhase } from "../../domain/dayState";

const kpiCache = new KpiCache();

export class KpiReportService {
  private readonly kpiStatsService: KpiStatsService;
  private readonly kpiAggregationService: KpiAggregationService;
  private readonly kpiFormattingService: KpiFormattingService;

  constructor() {
    this.kpiStatsService = new KpiStatsService();
    this.kpiAggregationService = new KpiAggregationService();
    this.kpiFormattingService = new KpiFormattingService();
  }

  async prepareKpiBulkData(
    employees: Employee[],
    startDate: string,
    endDate: string,
    sourceRevision: string,
  ) {
    const tIds = employees.map((e) => e.id);
    // Cache misses materialize whole months even for a one-day request.
    const contextStart = `${startDate.slice(0, 7)}-01`;
    const end = new Date(endDate);
    const contextEnd = formatDateUTCISO(
      new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0, 12)),
    );
    const [context, timeRecordsRaw, lockConfig] = await Promise.all([
      schedulingService.getSchedulingContext(tIds, contextStart, contextEnd),
      prisma.timeRecord.findMany({
        where: { employeeId: { in: tIds }, date: { gte: startDate, lte: endDate } },
      }),
      prisma.systemConfig.findUnique({ where: { key: "accounting_lock_date" } }),
    ]);

    const timeRecordsMap = new Map<string, TimeRecord[]>();
    for (let i = 0; i < timeRecordsRaw.length; i++) {
      const r = timeRecordsRaw[i];
      if (!timeRecordsMap.has(r.employeeId)) timeRecordsMap.set(r.employeeId, []);
      timeRecordsMap.get(r.employeeId)!.push(r);

      if (i > 0 && i % 500 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    const statsCacheMap = new Map<string, MonthlyEmployeeStats>();
    const months = new Set<string>();

    let curr = new Date(startDate);
    curr.setUTCDate(1);
    curr.setUTCHours(0, 0, 0, 0);

    const periodEnd = new Date(endDate);
    periodEnd.setUTCHours(23, 59, 59, 999);

    while (curr <= periodEnd) {
      months.add(`${curr.getUTCFullYear()}-${String(curr.getUTCMonth() + 1).padStart(2, "0")}`);
      curr.setUTCMonth(curr.getUTCMonth() + 1);
    }

    const monthList = Array.from(months);
    const CONCURRENCY_LIMIT = 3;
    for (let i = 0; i < monthList.length; i += CONCURRENCY_LIMIT) {
      const chunk = monthList.slice(i, i + CONCURRENCY_LIMIT);
      await Promise.all(
        chunk.map(async (mKey) => {
          const [y, m] = mKey.split("-").map(Number);
          const bulkStats = await kpiCache.getMonthlyStatsBulk(tIds, y, m);
          bulkStats.forEach((s) => {
            statsCacheMap.set(`${s.employeeId}_${mKey}`, s);
          });
        }),
      );
      await new Promise((resolve) => setImmediate(resolve));
    }

    return {
      sourceRevision,
      context: context as SchedulingContext,
      timeRecordsMap,
      statsCacheMap,
      lockConfigValue: lockConfig?.value || null,
    };
  }

  async getKpiSummary(filters: KpiFilters) {
    const { startDate, endDate } = this.resolveInclusiveRange(filters);
    const sourceRevision = await kpiCache.getSourceRevision();
    const employees = await this.getEmployees(filters, startDate, endDate);

    if (employees.length === 0) {
      return { kpis: {}, kpiDetails: {} };
    }

    const bulkData = await this.prepareKpiBulkData(employees, startDate, endDate, sourceRevision);
    const allEmpStats = await this.calculateAllPeriodStats(employees, startDate, endDate, bulkData);

    const summary = this.kpiAggregationService.createSummaryAccumulator();
    const details = this.kpiAggregationService.createSummaryDetails();

    for (let idx = 0; idx < allEmpStats.length; idx++) {
      this.kpiAggregationService.aggregateEmployeeSummary(
        employees[idx],
        allEmpStats[idx],
        summary,
        details,
      );

      if (idx > 0 && idx % 50 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    return this.kpiFormattingService.buildSummaryResponse(
      summary,
      details,
      startDate,
      endDate,
      employees.length,
    );
  }

  async getDetailedReport(filters: KpiFilters) {
    const { startDate, endDate } = this.resolveInclusiveRange(filters);
    const sourceRevision = await kpiCache.getSourceRevision();
    const employees = await this.getEmployees(filters, startDate, endDate);

    if (employees.length === 0) return { summary: [], details: {} };

    const bulkData = await this.prepareKpiBulkData(employees, startDate, endDate, sourceRevision);
    const allEmpStats = await this.calculateAllPeriodStats(employees, startDate, endDate, bulkData);

    for (let idx = 0; idx < allEmpStats.length; idx++) {
      if (idx > 0 && idx % 50 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    return this.kpiFormattingService.buildDetailedReport(employees, allEmpStats);
  }

  async getDashboardOverview(): Promise<DashboardOverview> {
    const { activeEmployees, employeeStatuses, anomalies } = await this.buildTeamSnapshot();

    const presentRecords = employeeStatuses.filter((s) =>
      ["en_jornada", "en_colacion"].includes(s.status),
    );

    return {
      teamStatus: {
        present: presentRecords.length,
        total: activeEmployees.length,
        // Solo el conteo: el detalle se consulta bajo demanda en
        // GET /api/kpis/anomalies (lo abre el modal del dashboard).
        anomaliesCount: anomalies.length,
      },
      // Proyección mínima: las vistas solo leen id/name/position y nadie lee
      // lastRecord (el tipo frontend ni lo declara). Ahorra ~80KB (~48%).
      employeeStatuses: employeeStatuses.map((entry) => ({
        status: entry.status,
        employee: {
          id: entry.employee.id,
          name: entry.employee.name,
          position: entry.employee.position,
        },
      })),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Detalle de anomalías del equipo para el modal del dashboard. Misma lógica
   * que alimenta `teamStatus.anomaliesCount` del overview; se sirve bajo
   * demanda para no re-engordar el payload del overview (commit de slim).
   */
  async getAnomalyRecords() {
    const { anomalies } = await this.buildTeamSnapshot();
    return {
      count: anomalies.length,
      anomalies,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Snapshot operativo del equipo: empleados activos, estado de jornada por
   * empleado y detección de anomalías (cierres anómalos, turnos abiertos
   * >14h sin justificación, faltas de marcaje del turno de ayer como registro
   * virtual `MISSING-<employeeId>-<date>`). Compartido por el overview y el
   * detalle de anomalías para que el conteo y la lista nunca diverjan.
   */
  private async buildTeamSnapshot() {
    const activeEmployees = await prisma.employee.findMany({ where: { status: "Activo" } });
    const today = new Date();
    const todayStr = toBusinessDateChile(today);
    const yesterdayStr = addBusinessDaysChile(todayStr, -1);

    const recentRecords = await prisma.timeRecord.findMany({
      where: { date: { gte: yesterdayStr, lte: todayStr } },
      orderBy: { date: "desc" },
    });

    const yesterdayEmployees = new Set(
      recentRecords
        .filter((record) => record.date === yesterdayStr)
        .map((record) => record.employeeId),
    );
    const latestByEmployee = new Map<string, TimeRecord>();
    recentRecords.forEach((rec) => {
      if (!latestByEmployee.has(rec.employeeId)) {
        latestByEmployee.set(rec.employeeId, rec);
      }
    });

    const nowMs = Date.now();
    const fourteenHoursInMs = 14 * 60 * 60 * 1000;
    const schedulingContext = await schedulingService.getSchedulingContext(
      activeEmployees.map((emp) => emp.id),
      yesterdayStr,
      todayStr,
    );

    // These per-employee lookups use the already-loaded context; yield between batches
    // to keep large rosters from holding the event loop for one long synchronous turn.
    const employeeStatuses = await mapInChunks(activeEmployees, async (emp) => {
      const record = latestByEmployee.get(emp.id);
      let status = this.kpiFormattingService.getEmployeeClockingStatus(record);

      if (status === "sin_turno") {
        const schedule = await schedulingService.getEmployeeDailyScheduleInfo(
          emp.id,
          today,
          schedulingContext,
          emp,
        );
        if (!schedule || !schedule.isWorkDay) {
          status = "sin_turno";
        } else if (schedule.startTime && record && deriveLegacyStatus(record) === "Ausente") {
          status = "ausente";
        } else {
          status = "por_iniciar";
        }
      }

      return {
        employee: emp,
        status,
        lastRecord: record ? this.kpiFormattingService.enrichRecord(record) : null,
      };
    });

    const anomalies: AnomalyRecord[] = [];

    const missingYesterdayCandidates = employeeStatuses.filter(
      (s) => !yesterdayEmployees.has(s.employee.id),
    );

    const yesterdayTargetDate = new Date(
      parseDateOnlyUTC(yesterdayStr).getTime() + 12 * 60 * 60 * 1000,
    );
    const yesterdaySchedules = await mapInChunks(missingYesterdayCandidates, (status) =>
      schedulingService.getEmployeeDailyScheduleInfo(
        status.employee.id,
        yesterdayTargetDate,
        schedulingContext,
        status.employee,
      ),
    );

    const missingYesterdaySchedulesMap = new Map(
      missingYesterdayCandidates.map((s, idx) => [s.employee.id, yesterdaySchedules[idx]]),
    );

    for (const s of employeeStatuses) {
      // Physical anomalies (AnomaliaManual, CerradoBySystem, etc)
      if (s.status === "anomalia" && s.lastRecord) {
        anomalies.push(s.lastRecord);
        continue;
      }

      // Check for overdue open shifts (exceeding 14h)
      if (s.lastRecord && derivePhase(s.lastRecord) === "Laborando") {
        const entradaTs = s.lastRecord.entrada ? new Date(s.lastRecord.entrada).getTime() : 0;
        if (entradaTs && nowMs - entradaTs > fourteenHoursInMs && !s.lastRecord.justification) {
          anomalies.push(s.lastRecord);
          continue;
        }
      }

      // Check for "Missing Marks" from YESTERDAY
      // Today's record does not prove that yesterday's assigned shift was recorded.
      if (!yesterdayEmployees.has(s.employee.id)) {
        // We only check yesterday to keep it fast
        const yesterdaySchedule = missingYesterdaySchedulesMap.get(s.employee.id);

        if (yesterdaySchedule?.isWorkDay && !yesterdaySchedule.justificationType) {
          // It's a missing mark anomaly! Create a virtual record for the UI
          anomalies.push({
            id: `MISSING-${s.employee.id}-${yesterdayStr}`,
            employeeId: s.employee.id,
            employeeName: s.employee.name,
            date: yesterdayStr,
            status: "SinMarcajeTurnoAsignado",
            justification: {
              type: "SYSTEM_ANOMALY",
              reason: "NO_TIME_RECORD_WITH_ASSIGNED_SHIFT",
              comment: "Falta marcaje para el turno asignado ayer.",
            },
          });
        }
      }
    }

    return { activeEmployees, employeeStatuses, anomalies };
  }

  async getDailyPlanningSummary() {
    const today = new Date();
    const activeEmployees = await prisma.employee.findMany({ where: { status: "Activo" } });
    const todayStr = toBusinessDateChile(today);
    const schedulingContext = await schedulingService.getSchedulingContext(
      activeEmployees.map((emp) => emp.id),
      todayStr,
      todayStr,
    );

    const stats = {
      onVacation: 0,
      onMedicalLeave: 0,
      onSpecialPermit: 0,
      onDayOff: 0,
      scheduled: 0,
      activeCount: activeEmployees.length,
    };

    const scheduleInfos = await mapInChunks(activeEmployees, (employee) =>
      schedulingService.getEmployeeDailyScheduleInfo(
        employee.id,
        today,
        schedulingContext,
        employee,
      ),
    );

    for (const scheduleInfo of scheduleInfos) {
      if (!scheduleInfo) continue;

      if (scheduleInfo.justificationType) {
        switch (scheduleInfo.justificationType) {
          case "Vacaciones":
            stats.onVacation++;
            break;
          case "Licencia Médica":
            stats.onMedicalLeave++;
            break;
          default:
            stats.onSpecialPermit++;
            break;
        }
      } else if (scheduleInfo.isWorkDay) {
        stats.scheduled++;
      } else if (scheduleInfo.scheduleText === "Día Libre") {
        stats.onDayOff++;
      }
    }

    return stats;
  }

  private async getEmployees(filters: KpiFilters, startDate: string, endDate: string) {
    const { employeeIds, area, cargo, workdayType } = filters;
    const where: Prisma.EmployeeWhereInput = {};
    if (employeeIds?.length) where.id = { in: employeeIds };
    if (area) where.area = area;
    if (cargo) where.position = cargo;
    if (workdayType) where.workdayType = workdayType;

    const candidates = await prisma.employee.findMany({ where });
    const inactiveIds = candidates.filter((e) => e.status !== "Activo").map((e) => e.id);
    if (inactiveIds.length === 0) return candidates;

    const [records, leaves, shifts] = await Promise.all([
      prisma.timeRecord.findMany({
        where: {
          employeeId: { in: inactiveIds },
          isDeleted: false,
          date: { gte: startDate, lte: endDate },
        },
        select: { employeeId: true },
        distinct: ["employeeId"],
      }),
      prisma.leaveRecord.findMany({
        where: {
          employeeId: { in: inactiveIds },
          isDeleted: false,
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { employeeId: true },
        distinct: ["employeeId"],
      }),
      prisma.assignedShift.findMany({
        where: {
          employeeId: { in: inactiveIds },
          isDeleted: false,
          startDate: { lte: endDate },
          OR: [{ endDate: null }, { endDate: { gte: startDate } }],
        },
        select: { employeeId: true },
        distinct: ["employeeId"],
      }),
    ]);

    const activeInRange = new Set<string>([
      ...records.map((r) => r.employeeId),
      ...leaves.map((l) => l.employeeId),
      ...shifts.map((s) => s.employeeId),
    ]);

    return candidates.filter((e) => e.status === "Activo" || activeInRange.has(e.id));
  }

  private resolveInclusiveRange(filters: KpiFilters): { startDate: string; endDate: string } {
    const { startDate, endDateExclusive, endDate } = filters;
    if (endDateExclusive) {
      return { startDate, endDate: toEndInclusive(endDateExclusive) };
    }
    if (!endDate) {
      throw new Error("KPI filters require endDate or endDateExclusive");
    }
    return { startDate, endDate };
  }

  private async calculateAllPeriodStats(
    employees: Employee[],
    startDate: string,
    endDate: string,
    bulkData: {
      sourceRevision: string;
      context: SchedulingContext;
      timeRecordsMap: Map<string, TimeRecord[]>;
      statsCacheMap: Map<string, MonthlyEmployeeStats>;
      lockConfigValue: string | null;
    },
  ) {
    const BATCH_SIZE = 10;
    const allEmpStats: PeriodStats[] = [];

    for (let i = 0; i < employees.length; i += BATCH_SIZE) {
      const batch = employees.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((emp) =>
          this.kpiStatsService.calculatePeriodStats(
            emp,
            new Date(startDate),
            new Date(endDate),
            bulkData.context,
            bulkData.sourceRevision,
            bulkData.timeRecordsMap,
            bulkData.statsCacheMap,
            bulkData.lockConfigValue,
          ),
        ),
      );
      allEmpStats.push(...batchResults);
      await new Promise((resolve) => setImmediate(resolve));
    }

    return allEmpStats;
  }
}
