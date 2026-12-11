import prisma from "../db";
import { endOfBusinessDayCL, parseBusinessDateCL, toEndInclusive } from "../../utils/timePolicy";
import type { KpiFilters } from "./types";

export interface OperationalCount {
  key: string;
  count: number;
}

export interface OperationalKpis {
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

const LONG_OPEN_THRESHOLD_HOURS = 14;
const EXAMPLE_LIMIT = 20;

const sortedCounts = (counts: Map<string, number>): OperationalCount[] =>
  [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * KPIs operativos del período (spec 147): agregados batch desde `time_records`
 * y desde los eventos `PUNCH_REJECTED` de `audit_logs`. Sin N+1: dos queries
 * y agregación en memoria acotada al rango validado por el flujo KPI.
 */
export class OperationalKpisService {
  async getOperationalKpis(filters: KpiFilters): Promise<OperationalKpis> {
    const startDate = filters.startDate;
    const endDate = filters.endDateExclusive
      ? toEndInclusive(filters.endDateExclusive)
      : (filters.endDate as string);
    const employeeIds = filters.employeeIds?.length ? filters.employeeIds : undefined;

    const [records, rejectionLogs] = await Promise.all([
      prisma.timeRecord.findMany({
        where: {
          date: { gte: startDate, lte: endDate },
          isDeleted: false,
          ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
          ...(filters.area ? { employeeArea: filters.area } : {}),
          ...(filters.cargo ? { employeePosition: filters.cargo } : {}),
          ...(filters.workdayType ? { employeeWorkdayType: filters.workdayType } : {}),
        },
        select: {
          employeeId: true,
          employeeName: true,
          date: true,
          entrada: true,
          salida: true,
          absenceKind: true,
          reviewReason: true,
        },
      }),
      prisma.auditLog.findMany({
        where: {
          action: "PUNCH_REJECTED",
          timestamp: {
            gte: parseBusinessDateCL(startDate),
            lte: endOfBusinessDayCL(endDate),
          },
        },
        select: { details: true },
      }),
    ]);

    const nowMs = Date.now();
    const byDay = new Map<
      string,
      { employeeId: string; employeeName: string; date: string; records: number }
    >();
    const absenceCounts = new Map<string, number>();
    const reviewCounts = new Map<string, number>();
    const longOpen: OperationalKpis["longOpenShifts"]["examples"] = [];

    for (const record of records) {
      const dayKey = `${record.employeeId}|${record.date}`;
      const day = byDay.get(dayKey);
      if (day) day.records += 1;
      else
        byDay.set(dayKey, {
          employeeId: record.employeeId,
          employeeName: record.employeeName,
          date: record.date,
          records: 1,
        });

      if (record.absenceKind) {
        absenceCounts.set(record.absenceKind, (absenceCounts.get(record.absenceKind) ?? 0) + 1);
      }
      if (record.reviewReason) {
        reviewCounts.set(record.reviewReason, (reviewCounts.get(record.reviewReason) ?? 0) + 1);
      }
      if (record.entrada && !record.salida) {
        const openMs = Date.parse(record.entrada) ? nowMs - Date.parse(record.entrada) : 0;
        const openHours = openMs / 3_600_000;
        if (openHours > LONG_OPEN_THRESHOLD_HOURS) {
          longOpen.push({
            employeeId: record.employeeId,
            employeeName: record.employeeName,
            date: record.date,
            entrada: record.entrada,
            openHours: round2(openHours),
          });
        }
      }
    }

    const multiTramo = [...byDay.values()]
      .filter((day) => day.records > 1)
      .sort((a, b) => b.date.localeCompare(a.date) || a.employeeName.localeCompare(b.employeeName));

    const rejectionCounts = new Map<string, number>();
    for (const log of rejectionLogs) {
      const details = (log.details ?? {}) as Record<string, unknown>;
      if (employeeIds && !employeeIds.includes(String(details.employeeId ?? ""))) continue;
      const reason = typeof details.reason === "string" ? details.reason : "UNKNOWN";
      rejectionCounts.set(reason, (rejectionCounts.get(reason) ?? 0) + 1);
    }

    longOpen.sort((a, b) => b.openHours - a.openHours);

    return {
      period: { startDate, endDate },
      punchRejections: {
        total: [...rejectionCounts.values()].reduce((sum, count) => sum + count, 0),
        byReason: sortedCounts(rejectionCounts),
      },
      longOpenShifts: {
        thresholdHours: LONG_OPEN_THRESHOLD_HOURS,
        count: longOpen.length,
        examples: longOpen.slice(0, EXAMPLE_LIMIT),
      },
      multiTramoDays: {
        count: multiTramo.length,
        examples: multiTramo.slice(0, EXAMPLE_LIMIT),
      },
      absencesByKind: sortedCounts(absenceCounts),
      reviewReasons: sortedCounts(reviewCounts),
    };
  }
}
