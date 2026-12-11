import { Employee, TimeRecord, MonthlyEmployeeStats } from "../../generated/prisma/client";
import prisma from "../db";
import { schedulingService, SchedulingContext } from "../schedulingService";
import {
  formatDateUTCISO,
  getChileMidnight,
  getMinutesFromMidnightChile,
  parseTimeToMinutes,
} from "../../utils/timeUtils";
import { KpiEngine } from "./KpiEngine";
import { readMonthlyBreakdown, serializeMonthlyBreakdown } from "./monthlyBreakdown";
import { KpiCache } from "./KpiCache";
import { DailyMetric, PeriodStats } from "./types";
import {
  aggregateDayAxes,
  deriveAbsenceKind,
  normalizeStateFromTimeRecordStatus,
} from "../../domain/dayState";

const kpiCache = new KpiCache();

export class KpiStatsService {
  /**
   * Core logic for calculating stats for a single employee over a period.
   * Handles both Locked (Cached) and Open (Real-time) months.
   */
  async calculatePeriodStats(
    emp: Employee,
    startDate: Date,
    endDate: Date,
    context: SchedulingContext,
    sourceRevision: string,
    preFetchedRecords?: Map<string, TimeRecord[]>,
    preFetchedStats?: Map<string, MonthlyEmployeeStats>,
    preFetchedLockConfig?: string | null,
  ): Promise<PeriodStats> {
    const stats: PeriodStats = {
      workedHours: 0,
      overtimeHours: 0,
      scheduledWorkdays: 0,
      tardinessCount: 0,
      absenceCount: 0,
      vacationDays: 0,
      medicalLeaveDays: 0,
      details: [],
    };

    let current = new Date(startDate);

    // Fetch all records for the entire range at once to avoid N+1 queries if not pre-fetched
    let localFetchedRecords: TimeRecord[] | undefined = undefined;
    if (!preFetchedRecords) {
      localFetchedRecords = await prisma.timeRecord.findMany({
        where: {
          employeeId: emp.id,
          date: {
            gte: formatDateUTCISO(startDate),
            lte: formatDateUTCISO(endDate),
          },
        },
      });
    }

    // We iterate month by month to leverage caching
    while (current <= endDate) {
      const y = current.getUTCFullYear();
      const m = current.getUTCMonth() + 1; // 1-12
      const monthStart = new Date(Date.UTC(y, m - 1, 1));
      const monthEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

      const rangeStartInMonth = current > monthStart ? current : monthStart;
      const rangeEndInMonth = endDate < monthEnd ? endDate : monthEnd;
      const startISO = formatDateUTCISO(rangeStartInMonth);
      const endISO = formatDateUTCISO(rangeEndInMonth);

      const isLocked = await kpiCache.isMonthLocked(y, m, preFetchedLockConfig);

      if (isLocked) {
        // --- LOCKED: Use Cache or View ---
        // For detailed breakdown, we prefer the "monthly cache" JSON (ensureMonthlyCache)
        // ensureMonthlyCache guarantees a persisted record exists
        const monthKey = `${y}-${String(m).padStart(2, "0")}`;
        let cached = preFetchedStats?.get(`${emp.id}_${monthKey}`);

        let dailyData = cached
          ? readMonthlyBreakdown(cached.dailyBreakdown, y, m, sourceRevision)
          : null;
        if (!dailyData) {
          cached = await this.ensureMonthlyCache(emp.id, y, m, emp, context, sourceRevision);
          dailyData = readMonthlyBreakdown(cached.dailyBreakdown, y, m, sourceRevision);
        }

        if (!dailyData) throw new Error("Invalid materialized monthly KPI cache");

        for (const day of dailyData) {
          const dIso = day.isoDate || day.date; // Handle legacy format if needed
          if (dIso && dIso >= startISO && dIso <= endISO) {
            stats.workedHours += Number(day.workedHours || 0);
            stats.overtimeHours += Math.max(0, Number(day.overtime || 0));
            if (Number(day.scheduledHours) > 0) stats.scheduledWorkdays++;

            if (day.status === "Atraso") stats.tardinessCount++;
            else if (day.status === "Ausente") stats.absenceCount++;
            else if (day.absenceKind === "Vacaciones" || day.status === "Vacaciones")
              stats.vacationDays++;
            else if (day.absenceKind === "Licencia Médica" || day.status === "Licencia Médica")
              stats.medicalLeaveDays++;

            stats.details.push(day);
          }
        }
      } else {
        // --- OPEN: Real-time Calculation ---
        // 1. Filter Records for this range from pre-fetched arrays
        let recordsForEmp: TimeRecord[];
        if (preFetchedRecords) {
          recordsForEmp = preFetchedRecords.get(emp.id) || [];
          recordsForEmp = recordsForEmp.filter((r) => r.date >= startISO && r.date <= endISO);
        } else {
          recordsForEmp = (localFetchedRecords || []).filter(
            (r) => r.date >= startISO && r.date <= endISO,
          );
        }

        const calculated = await this.calculateRangeMetrics(
          emp,
          rangeStartInMonth,
          rangeEndInMonth,
          context,
          recordsForEmp,
        );

        for (const day of calculated) {
          stats.workedHours += day.workedHours;
          stats.overtimeHours += Math.max(0, day.overtime);
          if (day.scheduledHours > 0) stats.scheduledWorkdays++;

          if (day.status === "Atraso") stats.tardinessCount++;
          else if (day.status === "Ausente") stats.absenceCount++;
          else if (day.absenceKind === "Vacaciones" || day.status === "Vacaciones")
            stats.vacationDays++;
          else if (day.absenceKind === "Licencia Médica" || day.status === "Licencia Médica")
            stats.medicalLeaveDays++;

          stats.details.push(day);
        }
      }

      // Increment to next month
      current = new Date(Date.UTC(y, m, 1));

      // Yield to event loop to prevent blocking during multi-year reports
      await new Promise((resolve) => setImmediate(resolve));
    }
    return stats;
  }

  // Ensure Logic
  async ensureMonthlyCache(
    employeeId: string,
    year: number,
    month: number,
    emp: Employee,
    globalContext: SchedulingContext,
    sourceRevision: string,
  ): Promise<MonthlyEmployeeStats> {
    const existing = await kpiCache.getMonthlyStats(employeeId, year, month);
    if (existing && readMonthlyBreakdown(existing.dailyBreakdown, year, month, sourceRevision))
      return existing;

    // Calculate using Period Stats logic for ONE ONE full month
    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const startStr = formatDateUTCISO(startDate);
    const endStr = formatDateUTCISO(endDate);
    const timeRecords = await prisma.timeRecord.findMany({
      where: { employeeId, date: { gte: startStr, lte: endStr } },
    });

    const calculated = await this.calculateRangeMetrics(
      emp,
      startDate,
      endDate,
      globalContext,
      timeRecords,
    );

    // Summarize
    const summary = {
      totalWorkedHours: calculated.reduce((sum, d) => sum + d.workedHours, 0),
      totalOvertime: calculated.reduce((sum, d) => sum + Math.max(0, d.overtime), 0),
      totalScheduled: calculated.reduce((sum, d) => sum + d.scheduledHours, 0),
      tardinessCount: calculated.filter((d) => d.status === "Atraso").length,
      absenceCount: calculated.filter((d) => d.status === "Ausente").length,
      vacationDays: calculated.filter(
        (d) => d.absenceKind === "Vacaciones" || d.status === "Vacaciones",
      ).length,
      medicalLeaveDays: calculated.filter(
        (d) => d.absenceKind === "Licencia Médica" || d.status === "Licencia Médica",
      ).length,
      dailyBreakdown: serializeMonthlyBreakdown(calculated, sourceRevision),
    };

    const monthKey = `${year}-${String(month).padStart(2, "0")}`;
    return await kpiCache.saveMonthlyStats({
      employeeId,
      month: monthKey,
      ...summary,
    });
  }

  async calculateRangeMetrics(
    emp: Employee,
    startDate: Date,
    endDate: Date,
    context: SchedulingContext,
    preFetchedRecords: TimeRecord[],
  ): Promise<DailyMetric[]> {
    const recordsMap = new Map<string, TimeRecord[]>();
    preFetchedRecords.forEach((r) => {
      if (!recordsMap.has(r.date)) recordsMap.set(r.date, []);
      recordsMap.get(r.date)!.push(r);
    });
    const dayNames = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
    const results: DailyMetric[] = [];

    const d = new Date(startDate);
    // Ensure 'd' has no ms/seconds to prevent minor < <= issues
    d.setUTCHours(0, 0, 0, 0);
    const end = new Date(endDate);

    const datesToProcess: Date[] = [];
    while (d <= end) {
      datesToProcess.push(new Date(d));
      d.setUTCDate(d.getUTCDate() + 1);
    }

    const CHUNK_SIZE = 10;
    // ⚡ Bolt Optimization: Replace sequential await in a loop with concurrent Promise.all execution.
    // Why: Awaiting each scheduleInfo separately for 30+ days was causing an N+1 blocking scenario.
    // Impact: Substantially speeds up multi-day KPI queries and detailed exports.
    for (let i = 0; i < datesToProcess.length; i += CHUNK_SIZE) {
      const chunk = datesToProcess.slice(i, i + CHUNK_SIZE);

      const chunkResults = await Promise.all(
        chunk.map(async (currDate) => {
          const dStr = formatDateUTCISO(currDate);
          const recordsForDay = recordsMap.get(dStr) || [];
          const recordForDay = recordsForDay[0];
          // Spec 143: tramos reales del día y fila dueña del snapshot de pauta.
          const workedRows = recordsForDay.filter((r) => r.entrada && r.entrada !== "SIN REGISTRO");
          const hasWorkRecord = workedRows.length > 0;
          const snapshotRow =
            workedRows.find((r) => r.scheduledHours !== null && r.scheduledHours !== undefined) ??
            recordsForDay.find(
              (r) => r.scheduledHours !== null && r.scheduledHours !== undefined,
            ) ??
            recordForDay;

          const chileDate = getChileMidnight(dStr);

          let scheduleInfo = await schedulingService.getEmployeeDailyScheduleInfo(
            emp.id,
            chileDate,
            context,
            emp,
          );

          if (
            snapshotRow &&
            snapshotRow.scheduledHours !== undefined &&
            snapshotRow.scheduledHours !== null
          ) {
            scheduleInfo = {
              scheduleText: snapshotRow.scheduledStartTime
                ? `${snapshotRow.scheduledStartTime} - ${snapshotRow.scheduledEndTime}`
                : "Día Libre",
              isWorkDay: snapshotRow.scheduledHours > 0,
              startTime: snapshotRow.scheduledStartTime || undefined,
              endTime: snapshotRow.scheduledEndTime || undefined,
              hours: snapshotRow.scheduledHours,
              colacionMinutes: snapshotRow.scheduledColacionMinutes || 0,
              justificationType: scheduleInfo?.justificationType,
              isHoliday: false,
            };
          }

          const isHoliday = scheduleInfo?.isHoliday || false;
          // Spec 143: sin punches manda la fila de ausencia; con punches el
          // día trabajado nunca se clasifica como leave.
          const absentRow =
            recordsForDay.find((r) => deriveAbsenceKind(r) !== null) ?? recordForDay;
          const stateFromRecord = hasWorkRecord
            ? undefined
            : normalizeStateFromTimeRecordStatus(absentRow ?? undefined);
          const recordAbsenceKind = hasWorkRecord
            ? null
            : deriveAbsenceKind(absentRow ?? undefined);
          const isLeave =
            !!stateFromRecord ||
            !!scheduleInfo?.justificationType ||
            recordAbsenceKind === "Vacaciones" ||
            recordAbsenceKind === "Licencia Médica" ||
            recordAbsenceKind === "Permiso Especial";
          let scheduledShift = "Libre";
          let actualClocks = "Sin Marcaje";
          let justificationType: string | undefined = undefined;
          let status = "Normal";
          let dailyScheduled = 0;
          let dailyWorked = 0;
          let dailyOvertime = 0;
          let colacionMinutes = 0;

          if (!hasWorkRecord && isLeave && emp.workdayType !== "Artículo 22") {
            justificationType =
              stateFromRecord || scheduleInfo?.justificationType || justificationType;
            status = justificationType;
            scheduledShift = justificationType;
            actualClocks = "N/A";
          } else {
            if (emp.workdayType === "Artículo 22" || !hasWorkRecord) {
              const metrics = KpiEngine.calculateDailyMetrics(
                recordForDay || {},
                scheduleInfo,
                emp.workdayType,
              );
              dailyScheduled = metrics.scheduledHours;
              dailyWorked = metrics.workedHours;
              dailyOvertime = metrics.overtimeHours;
            } else {
              // Spec 143: suma de tramos reales; la pauta se cuenta una vez y
              // el presunto de pauta (anomalía sin salida / ADM_ACK) solo
              // vale si ese tramo es el único trabajado del día.
              const perRow = workedRows.map((r) =>
                KpiEngine.calculateDailyMetrics(r, scheduleInfo, emp.workdayType),
              );
              dailyScheduled = KpiEngine.calculateDailyMetrics(
                snapshotRow || {},
                scheduleInfo,
                emp.workdayType,
              ).scheduledHours;
              dailyWorked = perRow.reduce((sum, m) => sum + m.workedHours, 0);
              if (workedRows.length > 1) {
                for (const m of perRow) {
                  if (
                    m.justificationType === "Sin Marcación de Salida" ||
                    m.justificationType === "Sin Marcación - Reconocida"
                  ) {
                    dailyWorked -= m.workedHours;
                  }
                }
              }
              dailyWorked = parseFloat(dailyWorked.toFixed(2));
              dailyOvertime = dailyWorked - dailyScheduled;
              if (dailyScheduled >= 11 && dailyOvertime > 0) dailyOvertime = 0;
              dailyOvertime = parseFloat(dailyOvertime.toFixed(2));
            }

            if (hasWorkRecord) {
              if (recordsForDay.length > 0) {
                const validPunches = (recordsForDay as TimeRecord[]).filter(
                  (r) => r.entrada && r.salida,
                );
                if (validPunches.length > 0) {
                  const firstIn = validPunches.reduce(
                    (min: number, r: TimeRecord) => Math.min(min, new Date(r.entrada!).getTime()),
                    Infinity,
                  );
                  const lastOut = validPunches.reduce(
                    (max: number, r: TimeRecord) => Math.max(max, new Date(r.salida!).getTime()),
                    0,
                  );
                  if (isFinite(firstIn) && lastOut > 0)
                    actualClocks = `${new Date(firstIn).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" })} - ${new Date(lastOut).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" })}`;
                } else if (workedRows[0]?.entrada) {
                  const earliestEntrada = workedRows.reduce(
                    (min, r) => Math.min(min, new Date(r.entrada!).getTime()),
                    Infinity,
                  );
                  actualClocks = `${new Date(earliestEntrada).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" })} - ???`;
                }
              }
              if (emp.workdayType !== "Artículo 22") {
                if (scheduleInfo?.isWorkDay) {
                  scheduledShift = `${scheduleInfo.startTime} - ${scheduleInfo.endTime}`;
                  const earliestMs = workedRows.reduce(
                    (min, r) => Math.min(min, new Date(r.entrada!).getTime()),
                    Infinity,
                  );
                  if (scheduleInfo.startTime && Number.isFinite(earliestMs)) {
                    const entMinutes = getMinutesFromMidnightChile(
                      new Date(earliestMs).toISOString(),
                    );
                    const schMinutes = parseTimeToMinutes(scheduleInfo.startTime);
                    if (entMinutes > schMinutes + 15) status = "Atraso";
                  }
                } else if (isHoliday) scheduledShift = scheduleInfo?.holidayName || "Feriado";
              }
            } else if (emp.workdayType !== "Artículo 22") {
              if (stateFromRecord) {
                justificationType = stateFromRecord;
                status = stateFromRecord;
                scheduledShift = stateFromRecord;
                actualClocks = "N/A";
              } else if (isHoliday) {
                scheduledShift = scheduleInfo?.holidayName || "Feriado";
                actualClocks = "N/A";
              } else if (scheduleInfo?.isWorkDay) {
                status = "Ausente";
                scheduledShift = `${scheduleInfo.startTime} - ${scheduleInfo.endTime}`;
                justificationType = "Ausencia no justificada";
              }
            }
            const completeBreakMinutes = workedRows.reduce((sum, r) => {
              if (!r.inicioColacion || !r.finColacion) return sum;
              const diff = new Date(r.finColacion).getTime() - new Date(r.inicioColacion).getTime();
              return diff > 0 ? sum + Math.round(diff / 60000) : sum;
            }, 0);
            if (completeBreakMinutes > 0) {
              colacionMinutes = completeBreakMinutes;
            } else if (scheduleInfo?.hasColacion)
              colacionMinutes = scheduleInfo.colacionMinutes || 0;
          }

          return {
            date: chileDate.toLocaleDateString("es-CL"),
            isoDate: dStr,
            dayOfWeek: dayNames[chileDate.getDay()],
            scheduledShift,
            actualClocks,
            scheduledHours: dailyScheduled,
            workedHours: dailyWorked,
            overtime: dailyOvertime,
            colacionMinutes,
            differenceHours: emp.workdayType === "Artículo 22" ? 0 : dailyWorked - dailyScheduled,
            justificationType: justificationType || (status === "Atraso" ? "Atraso" : undefined),
            isHoliday,
            status,
            // Spec 131/143: ejes del día agregados (multi-tramo) congelados
            // en el snapshot mensual.
            phase: aggregateDayAxes(recordsForDay).phase,
            absenceKind: hasWorkRecord ? null : aggregateDayAxes(recordsForDay).absenceKind,
          };
        }),
      );

      results.push(...chunkResults);

      await new Promise((resolve) => setImmediate(resolve));
    }

    return results;
  }
}
