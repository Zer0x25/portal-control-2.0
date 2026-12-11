import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import prisma from "../../src/services/db";
import { PunchService } from "../../src/services/PunchService";
import { getChileDateISO } from "../../src/utils/timeUtils";
import { ulid } from "ulid";

// Spec 142 (Fase B): salir con colación incompleta sin bloqueo de 60 min y
// bloqueo por licencia solo para ausencias de día completo.
describe("Punch sin fricción Fase B (spec 142)", () => {
  const testEmployeeId = ulid();
  const testUserId = ulid();
  const mockReq = {
    user: { id: testUserId, username: "punch_friction_b_tester", role: "Super_Administrador" },
  } as any;

  const today = () => getChileDateISO(new Date());
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

  const seedRecord = async (data: Record<string, unknown>) => {
    return prisma.timeRecord.create({
      data: {
        employeeId: testEmployeeId,
        employeeName: "Punch Friction B Employee",
        employeePosition: "Tester",
        employeeArea: "QA",
        employeeWorkdayType: "Normal",
        source: "TEST_SUITE",
        ...data,
      } as any,
    });
  };

  const seedLeave = async (type: string) => {
    return prisma.leaveRecord.create({
      data: {
        employeeId: testEmployeeId,
        type,
        startDate: today(),
        endDate: today(),
      },
    });
  };

  beforeAll(async () => {
    await prisma.employee.create({
      data: {
        id: testEmployeeId,
        name: "Punch Friction B Employee",
        rut: "22222222-2",
        position: "Tester",
        area: "QA",
        workdayType: "Normal",
        status: "Activo",
      },
    });
    await prisma.user.create({
      data: {
        id: testUserId,
        username: "punch_friction_b_tester",
        passwordHash: "dummy",
        role: "Super_Administrador",
      },
    });
  });

  beforeEach(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
    await prisma.leaveRecord.deleteMany({ where: { employeeId: testEmployeeId } });
  });

  afterAll(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
    await prisma.leaveRecord.deleteMany({ where: { employeeId: testEmployeeId } });
    await prisma.employee.delete({ where: { id: testEmployeeId } });
    await prisma.user.delete({ where: { id: testUserId } });
  });

  it("AC1/AC2: salida con colación incompleta de 30 min y pauta cierra Completado con excepción", async () => {
    await seedRecord({
      date: today(),
      entrada: hoursAgo(4),
      inicioColacion: new Date(Date.now() - 30 * 60_000).toISOString(),
      phase: "Laborando",
      scheduledStartTime: "08:00",
      scheduledEndTime: "18:00",
      scheduledHours: 9,
      scheduledColacionMinutes: 60,
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(result.action).toBe("SALIDA");
    expect(result.record.status).toBe("Completado");
    expect(result.exceptionApplied).toBe(true);
    expect(result.exceptionType).toBe("BREAK_INCOMPLETE_TIMEOUT");
    expect(result.requiresReview).toBe(false);
  });

  it("AC2: salida con colación incompleta sin pauta queda en anomalía con reviewReason BREAK_INCOMPLETE", async () => {
    const open = await seedRecord({
      date: today(),
      entrada: hoursAgo(4),
      inicioColacion: new Date(Date.now() - 30 * 60_000).toISOString(),
      phase: "Laborando",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(result.action).toBe("SALIDA");
    expect(result.record.status).toBe("AnomaliaManual");
    expect(result.requiresReview).toBe(true);
    const row = await prisma.timeRecord.findUniqueOrThrow({ where: { id: open.id } });
    expect(row.reviewReason).toBe("BREAK_INCOMPLETE");
    expect(row.salida).not.toBeNull();
  });

  it.each(["Licencia Médica", "Vacaciones", "DiaLibre"])(
    "AC3: ausencia de día completo (%s) bloquea el punch con ON_LEAVE",
    async (type) => {
      await seedLeave(type);

      await expect(
        PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada"),
      ).rejects.toThrow("ON_LEAVE");
    },
  );

  it("AC4: Permiso Especial vigente hoy no bloquea la entrada", async () => {
    await seedLeave("Permiso Especial");

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.status).toBe("Laborando");
    expect(result.record.date).toBe(today());
  });

  it("AC4b: Permiso Especial no bloquea tampoco con la fila materializada por la licencia", async () => {
    await seedLeave("Permiso Especial");
    await seedRecord({
      date: today(),
      phase: null,
      absenceKind: "PermisoEspecial",
      justification: JSON.stringify({ type: "Permiso Especial" }),
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.status).toBe("Laborando");
    expect(result.record.entrada).not.toBeNull();
  });
});
