import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import prisma from "../../src/services/db";
import { TimeRecordService } from "../../src/services/TimeRecordService";
import { getChileDateISO } from "../../src/utils/timeUtils";
import { ulid } from "ulid";

// Spec 143 (Fase C): agregación por día en asistencia diaria y matview KPI.
describe("Agregación multi-tramo (spec 143)", () => {
  const testEmployeeId = ulid();
  const today = () => getChileDateISO(new Date());

  const seed = async (data: Record<string, unknown>) => {
    return prisma.timeRecord.create({
      data: {
        employeeId: testEmployeeId,
        employeeName: "Punch Friction C Employee",
        employeePosition: "Tester",
        employeeArea: "QA",
        employeeWorkdayType: "Normal",
        source: "TEST_SUITE",
        ...data,
      } as any,
    });
  };

  beforeAll(async () => {
    await prisma.employee.create({
      data: {
        id: testEmployeeId,
        name: "Punch Friction C Employee",
        rut: "33333333-3",
        position: "Tester",
        area: "QA",
        workdayType: "Normal",
        status: "Activo",
      },
    });
  });

  beforeEach(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
  });

  afterAll(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
    await prisma.$executeRaw`REFRESH MATERIALIZED VIEW monthly_employee_kpis`;
    await prisma.employee.delete({ where: { id: testEmployeeId } });
  });

  it("AC1: dailyAttendance no marca atraso por el segundo tramo", async () => {
    const date = today();
    await seed({
      date,
      entrada: `${date}T12:00:00Z`,
      salida: `${date}T16:00:00Z`,
      phase: "Completado",
      scheduledStartTime: "09:00",
      scheduledHours: 8,
    });
    await seed({
      date,
      entrada: `${date}T20:00:00Z`,
      salida: null,
      phase: "Laborando",
      scheduledStartTime: "09:00",
      scheduledHours: 8,
    });

    const series = await TimeRecordService.dailyAttendance({
      desde: date,
      hasta: date,
      employeeId: testEmployeeId,
    });

    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ present: 1, total: 1, late: 0 });
  });

  it("AC1b: dailyAttendance sí marca atraso cuando la primera entrada es tarde", async () => {
    const date = today();
    await seed({
      date,
      entrada: `${date}T14:00:00Z`,
      salida: `${date}T18:00:00Z`,
      phase: "Completado",
      scheduledStartTime: "09:00",
      scheduledHours: 8,
    });

    const series = await TimeRecordService.dailyAttendance({
      desde: date,
      hasta: date,
      employeeId: testEmployeeId,
    });

    expect(series[0]).toMatchObject({ present: 1, late: 1 });
  });

  it("AC7: la matview suma tramos, cuenta la pauta una vez y no cuenta ausencia trabajada", async () => {
    const date = today();
    await seed({
      date,
      entrada: `${date}T12:00:00Z`,
      salida: `${date}T16:00:00Z`,
      phase: "Completado",
      scheduledHours: 8,
    });
    await seed({
      date,
      entrada: `${date}T20:00:00Z`,
      salida: `${date}T23:59:00Z`,
      phase: "Completado",
      scheduledHours: 8,
    });

    await prisma.$executeRaw`REFRESH MATERIALIZED VIEW monthly_employee_kpis`;
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT total_worked::float8 AS total_worked,
             total_scheduled::float8 AS total_scheduled,
             total_overtime::float8 AS total_overtime,
             absence_count
      FROM monthly_employee_kpis
      WHERE employee_id = ${testEmployeeId}
    `;

    expect(rows).toHaveLength(1);
    expect(rows[0].total_worked).toBeCloseTo(7.98, 1);
    expect(rows[0].total_scheduled).toBe(8);
    expect(rows[0].total_overtime).toBe(0);
    expect(rows[0].absence_count).toBe(0);
  });
});
