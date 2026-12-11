import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { createFastifyRuntime } from "../../src/fastify/runtime";
import { KpiStatsService } from "../../src/services/kpi/KpiStatsService";
import { KpiCache } from "../../src/services/kpi/KpiCache";
import { serializeMonthlyBreakdown } from "../../src/services/kpi/monthlyBreakdown";
import { withDirectTransaction, prismaDirect } from "../../src/services/db";
import { AuthService } from "../../src/services/AuthService";
import { addBusinessDaysChile, getChileDateISO } from "../../src/utils/timeUtils";
import { assertConnectedToTestDb, resetIntegrationDb } from "../integration/_support/testDb";
import { httpClient } from "./_support/http";
let fastify: FastifyInstance, token: string, actorId: string;
const employee = {
  id: "kpi-emp",
  name: "KPI Employee",
  rut: "12345678-9",
  position: "Operator",
  area: "Ops",
  workdayType: "Ordinaria",
  pin: "secret-pin",
};
const today = () => getChileDateISO(new Date());
const range = (date = today()) => ({ startDate: date, endDate: date });
const routes = [
  ["POST", "/api/kpis/summary"],
  ["POST", "/api/kpis/detailed-report"],
  ["POST", "/api/kpis/operational"],
  ["GET", "/api/kpis/overview"],
  ["GET", "/api/kpis/anomalies"],
  ["GET", "/api/kpis/daily-planning"],
] as const;
async function seedRecord(date: string) {
  await prismaDirect.employee.create({ data: employee });
  return prismaDirect.timeRecord.create({
    data: {
      employeeId: employee.id,
      employeeName: employee.name,
      date,
      entrada: `${date}T12:00:00.000Z`,
      salida: `${date}T20:00:00.000Z`,
      phase: "Completado",
      scheduledStartTime: "09:00",
      scheduledEndTime: "17:00",
      scheduledHours: 8,
      scheduledColacionMinutes: 0,
    },
  });
}
beforeAll(async () => {
  await assertConnectedToTestDb();
  fastify = createFastifyRuntime({
    allowedOrigins: [],
    trustProxy: 1,
    rateLimit: { max: 5000, timeWindow: 900000 },
    logger: false,
  });
  await fastify.ready();
});
beforeEach(async () => {
  await resetIntegrationDb();
  const actor = await prismaDirect.user.create({
    data: { username: "kpi-admin", role: "Super_Administrador", passwordHash: "test-only" },
  });
  actorId = actor.id;
  token = (
    await AuthService.createSession(actor.id, actor.username, actor.role, undefined, "spec018")
  ).token;
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await resetIntegrationDb();
  await fastify.close();
});
describe("Spec 018 KPI on Fastify", () => {
  const http = httpClient(
    () => fastify,
    () => token,
  );
  it("preserves empty response contracts without extra envelopes", async () => {
    expect((await http("POST", "/api/kpis/summary", range())).body).toEqual({
      kpis: {},
      kpiDetails: {},
    });
    expect((await http("POST", "/api/kpis/detailed-report", range())).body).toEqual({
      summary: [],
      details: {},
    });
    const overview = await http("GET", "/api/kpis/overview");
    expect(overview.status).toBe(200);
    expect(overview.body).toEqual({
      teamStatus: { present: 0, total: 0, anomaliesCount: 0 },
      employeeStatuses: [],
      timestamp: expect.any(String),
    });
    expect((await http("GET", "/api/kpis/daily-planning")).body).toEqual({
      onVacation: 0,
      onMedicalLeave: 0,
      onSpecialPermit: 0,
      onDayOff: 0,
      scheduled: 0,
      activeCount: 0,
    });
  });
  it("declares the runtime KPI/dashboard shapes (spec 145)", async () => {
    await seedRecord(today());
    const summary = await http("POST", "/api/kpis/summary", range());
    expect(summary.status).toBe(200);
    expect(Object.keys(summary.body).sort()).toEqual(["kpiDetails", "kpis"]);
    const declaredKpiKeys = [
      "absenceCount",
      "absenceRate",
      "avgWeeklyHours",
      "justifiedAbsenceRate",
      "medicalLeaveCount",
      "medicalLeaveRate",
      "overtimePercentage",
      "specialPermitCount",
      "specialPermitRate",
      "tardinessCount",
      "tardinessRate",
      "totalAbsenteeismRate",
      "totalOvertimeHours",
      "totalScheduledWorkdays",
      "totalWorkedHours",
      "unjustifiedAbsenceRate",
      "vacationCount",
      "vacationRate",
    ];
    expect(Object.keys(summary.body.kpis).filter((key) => !declaredKpiKeys.includes(key))).toEqual(
      [],
    );
    const detailed = await http("POST", "/api/kpis/detailed-report", range());
    expect(Object.keys(detailed.body).sort()).toEqual(["details", "summary"]);
    expect(Object.keys(detailed.body.summary[0]).sort()).toEqual([
      "absenceDays",
      "differenceHours",
      "employeeId",
      "name",
      "scheduledDays",
      "tardinessIncidents",
      "totalHoursScheduled",
      "totalHoursWorked",
      "workedDays",
    ]);
    const metricKeys = Object.keys(detailed.body.details[employee.id][0]);
    expect(
      metricKeys.filter(
        (key) =>
          ![
            "actualClocks",
            "absenceKind",
            "colacionMinutes",
            "date",
            "dayOfWeek",
            "differenceHours",
            "isHoliday",
            "isoDate",
            "justificationType",
            "overtime",
            "phase",
            "scheduledHours",
            "scheduledShift",
            "status",
            "workedHours",
          ].includes(key),
      ),
    ).toEqual([]);
    const overview = await http("GET", "/api/kpis/overview");
    expect(Object.keys(overview.body).sort()).toEqual([
      "employeeStatuses",
      "teamStatus",
      "timestamp",
    ]);
    expect(Object.keys(overview.body.teamStatus).sort()).toEqual([
      "anomaliesCount",
      "present",
      "total",
    ]);
    expect(Object.keys(overview.body.employeeStatuses[0]).sort()).toEqual(["employee", "status"]);
    expect(Object.keys(overview.body.employeeStatuses[0].employee).sort()).toEqual([
      "id",
      "name",
      "position",
    ]);
    const planning = await http("GET", "/api/kpis/daily-planning");
    expect(Object.keys(planning.body).sort()).toEqual([
      "activeCount",
      "onDayOff",
      "onMedicalLeave",
      "onSpecialPermit",
      "onVacation",
      "scheduled",
    ]);
  });
  it("keeps integrity internals out of KPI anomaly detail (spec 145)", async () => {
    await prismaDirect.employee.create({ data: employee });
    await prismaDirect.timeRecord.create({
      data: {
        employeeId: employee.id,
        employeeName: employee.name,
        date: today(),
        entrada: `${today()}T08:00:00.000Z`,
        phase: "AnomaliaManual",
        reviewReason: "EXCEEDED_14H",
        scheduledHours: 8,
      },
    });
    const detail = await http("GET", "/api/kpis/anomalies");
    expect(detail.status).toBe(200);
    expect(detail.body.anomalies.length).toBeGreaterThan(0);
    for (const anomaly of detail.body.anomalies) {
      expect(Object.keys(anomaly).filter((key) => key.startsWith("integrity"))).toEqual([]);
    }
    expect(JSON.stringify(detail.body)).not.toContain("secret-pin");
  });
  it("aggregates operational KPIs from records and punch-rejection audits (spec 147)", async () => {
    const day = today();
    const prev = addBusinessDaysChile(day, -1);
    const prev2 = addBusinessDaysChile(day, -2);
    await prismaDirect.employee.create({ data: employee });
    const base = { employeeId: employee.id, employeeName: employee.name };
    await prismaDirect.timeRecord.createMany({
      data: [
        {
          ...base,
          date: day,
          entrada: `${day}T12:00:00.000Z`,
          salida: `${day}T16:00:00.000Z`,
          phase: "Completado",
        },
        {
          ...base,
          date: day,
          entrada: `${day}T17:00:00.000Z`,
          salida: `${day}T20:00:00.000Z`,
          phase: "Completado",
        },
        {
          ...base,
          date: day,
          entrada: `${day}T08:00:00.000Z`,
          phase: "AnomaliaManual",
          reviewReason: "BREAK_INCOMPLETE",
        },
        { ...base, date: prev, phase: null, absenceKind: "Vacaciones" },
        {
          ...base,
          date: prev2,
          entrada: `${prev2}T08:00:00.000Z`,
          phase: "Laborando",
        },
      ],
    });
    await prismaDirect.auditLog.createMany({
      data: [
        {
          action: "PUNCH_REJECTED",
          category: "CTRL_HOURS",
          severity: "WARNING",
          outcome: "REJECTED",
          details: { reason: "ON_LEAVE", employeeId: employee.id },
        },
        {
          action: "PUNCH_REJECTED",
          category: "CTRL_HOURS",
          severity: "WARNING",
          outcome: "REJECTED",
          details: { reason: "ON_LEAVE", employeeId: employee.id },
        },
        {
          action: "PUNCH_REJECTED",
          category: "CTRL_HOURS",
          severity: "WARNING",
          outcome: "REJECTED",
          details: { reason: "PUNCH_COOLDOWN", employeeId: employee.id },
        },
      ],
    });

    const res = await http("POST", "/api/kpis/operational", { startDate: prev2, endDate: day });
    expect(res.status).toBe(200);
    expect(res.body.period).toEqual({ startDate: prev2, endDate: day });
    expect(res.body.punchRejections).toMatchObject({ total: 3 });
    expect(res.body.punchRejections.byReason).toEqual(
      expect.arrayContaining([
        { key: "ON_LEAVE", count: 2 },
        { key: "PUNCH_COOLDOWN", count: 1 },
      ]),
    );
    expect(res.body.longOpenShifts.count).toBeGreaterThanOrEqual(1);
    expect(res.body.longOpenShifts.examples[0]).toMatchObject({ employeeId: employee.id });
    expect(res.body.multiTramoDays).toMatchObject({ count: 1 });
    expect(res.body.multiTramoDays.examples[0]).toMatchObject({ date: day, records: 3 });
    expect(res.body.absencesByKind).toEqual([{ key: "Vacaciones", count: 1 }]);
    expect(res.body.reviewReasons).toEqual([{ key: "BREAK_INCOMPLETE", count: 1 }]);
  });
  it("calculates snapshot hours, filters area/IDs and honors exclusive precedence", async () => {
    await seedRecord(today());
    const details = await http("POST", "/api/kpis/detailed-report", range());
    expect(details.status).toBe(200);
    expect(details.body.summary[0]).toMatchObject({
      employeeId: employee.id,
      totalHoursWorked: 8,
      totalHoursScheduled: 8,
      workedDays: 1,
    });
    expect(details.body.details[employee.id]).toHaveLength(1);
    expect(details.body.details[employee.id][0]).toMatchObject({
      isoDate: today(),
      workedHours: 8,
      scheduledHours: 8,
    });
    const summary = await http("POST", "/api/kpis/summary", range());
    expect(summary.status).toBe(200);
    expect(summary.body.kpis.totalWorkedHours).toBe(8);
    expect(
      (await http("POST", "/api/kpis/summary", { ...range(), area: "Other" })).body.kpis,
    ).toEqual({});
    expect(
      (await http("POST", "/api/kpis/detailed-report", { ...range(), employeeIds: ["missing"] }))
        .body.summary,
    ).toEqual([]);
    expect(
      (await http("POST", "/api/kpis/detailed-report", { ...range(), endDateExclusive: today() }))
        .status,
    ).toBe(400);
    expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(0);
  });
  it("validates ranges/body types and characterizes regex-only calendar validation", async () => {
    for (const payload of [
      {},
      { startDate: "not-a-date", endDate: "2026-03-01" },
      { startDate: "2026-01-02", endDate: "2026-01-01" },
      { startDate: "2020-01-01", endDate: "2022-01-01" },
      { ...range(), employeeIds: "invalid" },
    ]) {
      for (const url of ["/api/kpis/summary", "/api/kpis/detailed-report"])
        expect((await http("POST", url, payload)).status).toBe(400);
    }
    // Existing date schema checks shape only; nonexistent calendar dates remain legacy debt.
    for (const url of ["/api/kpis/summary", "/api/kpis/detailed-report"])
      expect(
        (await http("POST", url, { startDate: "2026-02-30", endDate: "2026-03-01" })).status,
      ).toBe(200);
    expect(
      (
        await http("POST", "/api/kpis/summary", {
          startDate: "2020-01-01",
          endDate: "2024-01-01",
          employeeIds: ["missing"],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await http("POST", "/api/kpis/summary", {
          startDate: "2020-01-01",
          endDate: "2024-01-01",
          employeeId: "missing",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await http("POST", "/api/kpis/summary", {
          startDate: "2020-01-01",
          endDate: "2026-01-01",
          employeeId: "missing",
        })
      ).status,
    ).toBe(400);
    expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(0);
  });
  it("reuses unchanged monthly cache and refreshes it after source changes", async () => {
    const record = await seedRecord("2020-01-06");
    const first = await http("POST", "/api/kpis/detailed-report", range("2020-01-06"));
    expect(first.status).toBe(200);
    expect(first.body.summary[0].totalHoursWorked).toBe(8);
    expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(1);
    const originalCache = await prismaDirect.monthlyEmployeeStats.findFirstOrThrow();
    expect((await http("POST", "/api/kpis/detailed-report", range("2020-01-06"))).body).toEqual(
      first.body,
    );
    expect((await prismaDirect.monthlyEmployeeStats.findFirstOrThrow()).updatedAt).toEqual(
      originalCache.updatedAt,
    );
    await prismaDirect.timeRecord.update({
      where: { id: record.id },
      data: { salida: "2020-01-06T22:00:00.000Z" },
    });
    const next = await http("POST", "/api/kpis/detailed-report", range("2020-01-06"));
    expect(next.status).toBe(200);
    expect(next.body.summary[0].totalHoursWorked).toBe(10);
    await prismaDirect.monthlyEmployeeStats.updateMany({ data: { dailyBreakdown: "not-json" } });
    const repaired = await http("POST", "/api/kpis/detailed-report", range("2020-01-06"));
    expect(repaired.status).toBe(200);
    expect(repaired.body.summary[0].totalHoursWorked).toBe(10);
    expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(1);
  });
  it("does not reuse a calculation that finishes after a committed source change", async () => {
    const record = await seedRecord("2020-01-06");
    const original = KpiStatsService.prototype.calculateRangeMetrics;
    const spy = vi
      .spyOn(KpiStatsService.prototype, "calculateRangeMetrics")
      .mockImplementationOnce(async function (...args) {
        const days = await original.apply(this, args);
        // Deterministic interleaving: inputs computed, then source committed, then cache saved.
        await prismaDirect.timeRecord.update({
          where: { id: record.id },
          data: { salida: "2020-01-06T22:00:00.000Z" },
        });
        return days;
      });
    try {
      expect((await http("POST", "/api/kpis/detailed-report", range("2020-01-06"))).status).toBe(
        200,
      );
      const stale = JSON.parse(
        (await prismaDirect.monthlyEmployeeStats.findFirstOrThrow()).dailyBreakdown,
      );
      expect(stale.sourceRevision).not.toBe(await new KpiCache().getSourceRevision());
      const next = await http("POST", "/api/kpis/detailed-report", range("2020-01-06"));
      expect(next.status).toBe(200);
      expect(next.body.summary[0].totalHoursWorked).toBe(10);
      const fresh = JSON.parse(
        (await prismaDirect.monthlyEmployeeStats.findFirstOrThrow()).dailyBreakdown,
      );
      expect(fresh.sourceRevision).toBe(await new KpiCache().getSourceRevision());
    } finally {
      spy.mockRestore();
    }
  });
  it("keeps the generation and cache valid when a source transaction rolls back", async () => {
    const record = await seedRecord("2020-01-06");
    const first = await http("POST", "/api/kpis/detailed-report", range("2020-01-06"));
    const revision = await new KpiCache().getSourceRevision();
    const cache = await prismaDirect.monthlyEmployeeStats.findFirstOrThrow();
    await expect(
      withDirectTransaction(async (tx) => {
        await tx.timeRecord.update({
          where: { id: record.id },
          data: { salida: "2020-01-06T22:00:00.000Z" },
        });
        throw new Error("test rollback");
      }),
    ).rejects.toThrow("test rollback");
    expect(await new KpiCache().getSourceRevision()).toBe(revision);
    expect((await http("POST", "/api/kpis/detailed-report", range("2020-01-06"))).body).toEqual(
      first.body,
    );
    expect((await prismaDirect.monthlyEmployeeStats.findFirstOrThrow()).updatedAt).toEqual(
      cache.updatedAt,
    );
  });
  it("refreshes scheduling cache after pattern, assignment, leave, holiday and employee changes", async () => {
    await prismaDirect.employee.create({ data: employee });
    const date = "2020-01-20";
    const fetchDay = async () => {
      const response = await http("POST", "/api/kpis/detailed-report", range(date));
      expect(response.status).toBe(200);
      return response.body.details[employee.id][0];
    };
    expect((await fetchDay()).scheduledHours).toBe(0);
    await prismaDirect.shiftPattern.create({
      data: {
        id: "revision-pattern",
        name: "Daily",
        cycleLengthDays: 1,
        dailySchedules: JSON.stringify([
          { dayIndex: 0, isOffDay: false, startTime: "09:00", endTime: "17:00", hours: 8 },
        ]),
      },
    });
    const assignment = await prismaDirect.assignedShift.create({
      data: {
        employeeId: employee.id,
        shiftPatternId: "revision-pattern",
        startDate: date,
        endDate: date,
      },
    });
    expect((await fetchDay()).scheduledHours).toBe(8);
    await prismaDirect.shiftPattern.update({
      where: { id: "revision-pattern" },
      data: {
        dailySchedules: JSON.stringify([
          { dayIndex: 0, isOffDay: false, startTime: "09:00", endTime: "15:00", hours: 6 },
        ]),
      },
    });
    expect((await fetchDay()).scheduledHours).toBe(6);
    const leave = await prismaDirect.leaveRecord.create({
      data: {
        employeeId: employee.id,
        type: "Vacaciones",
        startDate: date,
        endDate: date,
      },
    });
    expect((await fetchDay()).status).toBe("Vacaciones");
    await prismaDirect.leaveRecord.update({ where: { id: leave.id }, data: { isDeleted: true } });
    expect((await fetchDay()).scheduledHours).toBe(6);
    const holiday = await prismaDirect.holiday.create({ data: { date, name: "Changed holiday" } });
    expect((await fetchDay()).isHoliday).toBe(true);
    await prismaDirect.holiday.delete({ where: { id: holiday.id } });
    expect((await fetchDay()).isHoliday).toBe(false);
    await prismaDirect.employee.update({
      where: { id: employee.id },
      data: { workdayType: "Artículo 22" },
    });
    expect((await fetchDay()).scheduledHours).toBe(0);
    await prismaDirect.employee.update({
      where: { id: employee.id },
      data: { workdayType: "Ordinaria" },
    });
    await prismaDirect.assignedShift.update({
      where: { id: assignment.id },
      data: { isDeleted: true },
    });
    expect((await fetchDay()).scheduledHours).toBe(0);
  });
  it("materializes full-month context from a partial query and replaces legacy cache", async () => {
    await seedRecord("2020-01-06");
    await prismaDirect.shiftPattern.create({
      data: {
        id: "monthly-pattern",
        name: "Daily",
        cycleLengthDays: 1,
        dailySchedules: JSON.stringify([
          { dayIndex: 0, isOffDay: false, startTime: "09:00", endTime: "17:00", hours: 8 },
        ]),
      },
    });
    await prismaDirect.assignedShift.create({
      data: {
        employeeId: employee.id,
        shiftPatternId: "monthly-pattern",
        startDate: "2020-01-15",
        endDate: "2020-01-31",
      },
    });
    await prismaDirect.leaveRecord.create({
      data: {
        employeeId: employee.id,
        type: "Vacaciones",
        startDate: "2020-01-21",
        endDate: "2020-01-21",
      },
    });
    await prismaDirect.holiday.create({ data: { date: "2020-01-22", name: "Monthly holiday" } });
    expect((await http("POST", "/api/kpis/detailed-report", range("2020-01-06"))).status).toBe(200);
    const cache = await prismaDirect.monthlyEmployeeStats.findFirstOrThrow();
    const stored = JSON.parse(cache.dailyBreakdown);
    expect(stored.version).toBe(5); // spec 143: caché multi-tramo v5
    expect(stored.days).toHaveLength(31);
    expect(stored.days[19]).toMatchObject({ isoDate: "2020-01-20", scheduledHours: 8 });
    expect(stored.days[20].status).toBe("Vacaciones");
    expect(stored.days[21].isHoliday).toBe(true);
    const warm = await http("POST", "/api/kpis/detailed-report", range("2020-01-20"));
    expect(warm.body.details[employee.id][0].scheduledHours).toBe(8);
    // Legacy arrays cannot certify full-month context; regenerate them lazily.
    await prismaDirect.monthlyEmployeeStats.update({
      where: { id: cache.id },
      data: { dailyBreakdown: "[]" },
    });
    const repaired = await http("POST", "/api/kpis/detailed-report", range("2020-01-21"));
    expect(repaired.status).toBe(200);
    expect(repaired.body.details[employee.id][0].status).toBe("Vacaciones");
    expect(
      JSON.parse((await prismaDirect.monthlyEmployeeStats.findFirstOrThrow()).dailyBreakdown)
        .version,
    ).toBe(5);
  });
  it("returns 500 on actual cache write failure without inserting partial cache", async () => {
    await seedRecord("2020-01-06");
    await prismaDirect.$executeRaw`CREATE FUNCTION test_kpi_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'spec018 cache failed'; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_kpi_fail BEFORE INSERT ON monthly_employee_stats FOR EACH ROW EXECUTE FUNCTION test_kpi_fail()`;
    try {
      expect((await http("POST", "/api/kpis/summary", range("2020-01-06"))).status).toBe(500);
      expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(0);
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_kpi_fail ON monthly_employee_stats`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_kpi_fail()`;
    }
  });
  it("omits PIN from overview and absence details while preserving planning counts", async () => {
    await prismaDirect.employee.create({ data: employee });
    await prismaDirect.timeRecord.create({
      data: {
        employeeId: employee.id,
        employeeName: employee.name,
        date: today(),
        scheduledHours: 8,
      },
    });
    const overview = await http("GET", "/api/kpis/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.employeeStatuses[0].employee.id).toBe(employee.id);
    expect(overview.body.employeeStatuses[0].employee).not.toHaveProperty("pin");
    // Contrato esbelto: solo id/name/position, sin lastRecord.
    expect(Object.keys(overview.body.employeeStatuses[0]).sort()).toEqual(["employee", "status"]);
    expect(Object.keys(overview.body.employeeStatuses[0].employee).sort()).toEqual([
      "id",
      "name",
      "position",
    ]);
    const summary = await http("POST", "/api/kpis/summary", range());
    expect(summary.status).toBe(200);
    // Legacy explicit Ausente normalizes to 'Ausencia no justificada', so the aggregator omits it.
    expect(JSON.stringify(summary.body)).not.toContain("secret-pin");
    expect((await http("GET", "/api/kpis/daily-planning")).body.activeCount).toBe(1);
  });
  it("serves anomaly detail on demand consistent with the overview count", async () => {
    // Unemployed today with an assigned shift yesterday: missing-mark anomaly
    // (registro virtual) + record "Ausente" today does not add a second one.
    await prismaDirect.employee.create({ data: employee });
    await prismaDirect.timeRecord.create({
      data: {
        employeeId: employee.id,
        employeeName: employee.name,
        date: today(),
        scheduledHours: 8,
      },
    });

    const [overview, detail] = await Promise.all([
      http("GET", "/api/kpis/overview"),
      http("GET", "/api/kpis/anomalies"),
    ]);

    expect(overview.status).toBe(200);
    expect(detail.status).toBe(200);
    // El conteo del overview y el detalle bajo demanda comparten la misma lógica.
    expect(detail.body.count).toBe(overview.body.teamStatus.anomaliesCount);
    expect(Array.isArray(detail.body.anomalies)).toBe(true);
    expect(detail.body.anomalies).toHaveLength(overview.body.teamStatus.anomaliesCount);
    expect(typeof detail.body.timestamp).toBe("string");
    if (detail.body.anomalies.length > 0) {
      // Sin PII sensible en el detalle (mismo criterio del overview).
      expect(JSON.stringify(detail.body)).not.toContain("secret-pin");
      for (const anomaly of detail.body.anomalies) {
        expect(typeof anomaly.id).toBe("string");
        expect(typeof anomaly.employeeId).toBe("string");
      }
    }
  });
  it.each(["missing", "vacation", "holiday", "recorded"])(
    "evaluates Chile yesterday with its own context (%s)",
    async (scenario) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-07T01:00:00Z")); // Chile October 6, UTC October 7.
      const day = "2026-10-06",
        yesterday = "2026-10-05";
      await prismaDirect.employee.create({ data: employee });
      await prismaDirect.shiftPattern.create({
        data: {
          id: "kpi-pattern",
          name: "Daily",
          cycleLengthDays: 1,
          dailySchedules: JSON.stringify([
            { dayIndex: 0, isOffDay: false, startTime: "09:00", endTime: "17:00", hours: 8 },
          ]),
        },
      });
      await prismaDirect.assignedShift.create({
        data: {
          employeeId: employee.id,
          shiftPatternId: "kpi-pattern",
          startDate: yesterday,
          endDate: yesterday,
        },
      });
      // A mark today must not conceal yesterday's missing mark.
      await prismaDirect.timeRecord.create({
        data: {
          employeeId: employee.id,
          employeeName: employee.name,
          date: day,
          phase: "Laborando",
          entrada: "2026-10-07T00:00:00Z",
        },
      });
      if (scenario === "vacation")
        await prismaDirect.leaveRecord.create({
          data: {
            employeeId: employee.id,
            type: "Vacaciones",
            startDate: yesterday,
            endDate: yesterday,
          },
        });
      if (scenario === "holiday")
        await prismaDirect.holiday.create({ data: { date: yesterday, name: "Yesterday holiday" } });
      if (scenario === "recorded")
        await prismaDirect.timeRecord.create({
          data: {
            employeeId: employee.id,
            employeeName: employee.name,
            date: yesterday,
            phase: "Completado",
          },
        });
      await prismaDirect.timeRecord.create({
        data: {
          employeeId: employee.id,
          employeeName: employee.name,
          date: "2026-10-07",
        },
      });
      const overview = await http("GET", "/api/kpis/overview");
      expect(overview.status).toBe(200);
      expect(overview.body.employeeStatuses[0].status).toBe("en_jornada");
      // Solo conteo de anomalías (sin el array de filas sintéticas).
      expect(overview.body.teamStatus.anomaliesCount).toBe(scenario === "missing" ? 1 : 0);
      // Today's one-day leave must be loaded despite the UTC date being tomorrow.
      await prismaDirect.leaveRecord.create({
        data: { employeeId: employee.id, type: "Vacaciones", startDate: day, endDate: day },
      });
      const planning = await http("GET", "/api/kpis/daily-planning");
      expect(planning.status).toBe(200);
      expect(planning.body).toMatchObject({ onVacation: 1, scheduled: 0, activeCount: 1 });
    },
  );
  it("allows Reloj_Control on every route", async () => {
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Reloj_Control" } });
    for (const [method, url] of routes)
      expect((await http(method, url, method === "POST" ? range() : undefined)).status).toBe(200);
  });
  it.each(routes)("enforces persisted sessions and roles on Fastify %s", async (method, url) => {
    const body = method === "POST" ? range() : undefined;
    expect((await http(method, url, body, null)).status).toBe(401);
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    expect((await http(method, url, body)).status).toBe(403);
    expect(await prismaDirect.monthlyEmployeeStats.count()).toBe(0);
  });
  it("supports employeeId, departmentId, cargo, workdayType and includes inactive employees only with range activity", async () => {
    const date = today();
    await seedRecord(date);
    await prismaDirect.employee.create({
      data: {
        id: "kpi-archived-active",
        name: "Archived Active",
        rut: "99887766-5",
        position: "Supervisor",
        area: "Logistica",
        workdayType: "Artículo 22",
        status: "Archivado",
        pin: "pin-1",
      },
    });
    await prismaDirect.timeRecord.create({
      data: {
        employeeId: "kpi-archived-active",
        employeeName: "Archived Active",
        date,
        entrada: `${date}T12:00:00.000Z`,
        salida: `${date}T16:00:00.000Z`,
        phase: "Completado",
        scheduledStartTime: "09:00",
        scheduledEndTime: "13:00",
        scheduledHours: 4,
        scheduledColacionMinutes: 0,
      },
    });
    await prismaDirect.employee.create({
      data: {
        id: "kpi-archived-idle",
        name: "Archived Idle",
        rut: "55443322-1",
        position: "Supervisor",
        area: "Logistica",
        workdayType: "Artículo 22",
        status: "Archivado",
        pin: "pin-2",
      },
    });

    const byEmployeeId = await http("POST", "/api/kpis/summary", {
      ...range(date),
      employeeId: employee.id,
    });
    expect(byEmployeeId.status).toBe(200);
    expect(byEmployeeId.body.kpis.totalWorkedHours).toBe(8);

    const byDeptAndWorkday = await http("POST", "/api/kpis/detailed-report", {
      ...range(date),
      departmentId: "Logistica",
      cargo: "Supervisor",
      workdayType: "Artículo 22",
    });
    expect(byDeptAndWorkday.status).toBe(200);
    expect(
      byDeptAndWorkday.body.summary.map((row: { employeeId: string }) => row.employeeId),
    ).toEqual(["kpi-archived-active"]);

    const overview = await http("GET", "/api/kpis/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.teamStatus.total).toBe(1);
  });
  it("clamps negative overtime to 0 when reading locked month dailyBreakdown", async () => {
    await prismaDirect.employee.create({ data: employee });
    await prismaDirect.systemConfig.create({
      data: { key: "accounting_lock_date", value: "2026-02-01" },
    });
    const sourceRevision = await new KpiCache().getSourceRevision();
    const janDays = Array.from({ length: 31 }, (_, idx) => {
      const dd = String(idx + 1).padStart(2, "0");
      return {
        date: `${dd}-01-2026`,
        isoDate: `2026-01-${dd}`,
        dayOfWeek: "jue",
        scheduledShift: "09:00-17:00",
        actualClocks: "09:00-15:00",
        scheduledHours: 8,
        workedHours: 6,
        overtime: -2,
        colacionMinutes: 0,
        differenceHours: -2,
        isHoliday: false,
        status: "Normal",
      };
    });
    await prismaDirect.monthlyEmployeeStats.create({
      data: {
        employeeId: employee.id,
        month: "2026-01",
        totalWorkedHours: 6,
        totalOvertime: -2,
        totalScheduled: 8,
        tardinessCount: 0,
        absenceCount: 0,
        vacationDays: 0,
        medicalLeaveDays: 0,
        dailyBreakdown: serializeMonthlyBreakdown(janDays, sourceRevision),
      },
    });

    const summary = await http("POST", "/api/kpis/summary", {
      startDate: "2026-01-15",
      endDate: "2026-01-15",
    });
    expect(summary.status).toBe(200);
    expect(summary.body.kpis.totalOvertimeHours).toBe(0);
  });
});

it("keeps all revision stripes and commits every concurrent source increment", async () => {
  const rows = await prismaDirect.kpiSourceRevision.findMany({ orderBy: { id: "asc" } });
  expect(rows.map((row) => row.id)).toEqual(Array.from({ length: 64 }, (_, index) => index + 1));
  const before = BigInt(await new KpiCache().getSourceRevision());
  await Promise.all(
    Array.from({ length: 16 }, (_, index) =>
      withDirectTransaction(async (tx) => {
        await tx.employee.create({
          data: {
            id: `stripe-${index}`,
            name: `Stripe ${index}`,
            rut: `stripe-${index}`,
            position: "Fixture",
            area: "Fixture",
            workdayType: "Full-Time",
          },
        });
      }),
    ),
  );
  expect(BigInt(await new KpiCache().getSourceRevision()) - before).toBe(16n);
});
