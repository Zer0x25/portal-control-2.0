import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import prisma from "../../src/services/db";
import { PunchService } from "../../src/services/PunchService";
import { getChileDateISO } from "../../src/utils/timeUtils";
import { ulid } from "ulid";

// Spec 141 (Fase A): la anomalía no bloquea la marcación, segundo tramo el
// mismo día, turno nocturno con prioridad de la jornada de ayer y umbrales
// contra la pauta. Todos los timestamps semilla quedan a >15s del presente
// para no disparar el cooldown anti-doble-marcaje (15s, se conserva).
describe("Punch sin fricción (spec 141)", () => {
  const testEmployeeId = ulid();
  const testUserId = ulid();
  const mockReq = {
    user: { id: testUserId, username: "punch_friction_tester", role: "Super_Administrador" },
  } as any;

  const today = () => getChileDateISO(new Date());
  const yesterday = () => getChileDateISO(new Date(Date.now() - 86_400_000));
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

  const seed = async (data: Record<string, unknown>) => {
    return prisma.timeRecord.create({
      data: {
        employeeId: testEmployeeId,
        employeeName: "Punch Friction Employee",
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
        name: "Punch Friction Employee",
        rut: "11111111-1",
        position: "Tester",
        area: "QA",
        workdayType: "Normal",
        status: "Activo",
      },
    });
    await prisma.user.create({
      data: {
        id: testUserId,
        username: "punch_friction_tester",
        passwordHash: "dummy",
        role: "Super_Administrador",
      },
    });
  });

  beforeEach(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
  });

  afterAll(async () => {
    await prisma.timeRecord.deleteMany({ where: { employeeId: testEmployeeId } });
    await prisma.employee.delete({ where: { id: testEmployeeId } });
    await prisma.user.delete({ where: { id: testUserId } });
  });

  it("AC1: anomalía cerrada hoy no bloquea una entrada nueva (segundo registro)", async () => {
    const anomaly = await seed({
      date: today(),
      entrada: hoursAgo(5),
      inicioColacion: hoursAgo(4),
      finColacion: hoursAgo(3),
      salida: hoursAgo(1),
      phase: "AnomaliaManual",
      reviewReason: "EXCEEDED_12H",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.id).not.toBe(anomaly.id);
    const rows = await prisma.timeRecord.findMany({
      where: { employeeId: testEmployeeId, date: today() },
    });
    expect(rows).toHaveLength(2);
    const kept = await prisma.timeRecord.findUnique({ where: { id: anomaly.id } });
    expect(kept?.phase).toBe("AnomaliaManual");
    expect(kept?.salida).toBe(anomaly.salida);
  });

  it("AC2: jornada completada hoy permite una segunda entrada el mismo día", async () => {
    const done = await seed({
      date: today(),
      entrada: hoursAgo(6),
      inicioColacion: hoursAgo(4),
      finColacion: hoursAgo(3),
      salida: hoursAgo(2),
      phase: "Completado",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.id).not.toBe(done.id);
    expect(result.record.status).toBe("Laborando");
  });

  it("AC3: auto-cierre el mismo día no bloquea la entrada inmediata siguiente", async () => {
    const orphan = await seed({
      date: today(),
      entrada: hoursAgo(15),
      phase: "Laborando",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.id).not.toBe(orphan.id);
    const closed = await prisma.timeRecord.findUnique({ where: { id: orphan.id } });
    expect(closed?.phase).toBe("AnomaliaManual");
  });

  it("AC4: salida nocturna cae en la jornada de ayer aunque exista fila de hoy", async () => {
    const night = await seed({
      date: yesterday(),
      entrada: hoursAgo(12),
      inicioColacion: hoursAgo(10),
      finColacion: hoursAgo(9.5),
      phase: "Laborando",
      scheduledHours: 12,
    });
    const todayRow = await seed({ date: today(), phase: null });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(result.action).toBe("SALIDA");
    expect(result.record.id).toBe(night.id);
    expect(result.record.status).toBe("Completado");
    const todayKept = await prisma.timeRecord.findUnique({ where: { id: todayRow.id } });
    expect(todayKept?.entrada).toBeNull();
  });

  it("AC4b: el flujo automático nocturno también cierra la jornada de ayer", async () => {
    const night = await seed({
      date: yesterday(),
      entrada: hoursAgo(12),
      inicioColacion: hoursAgo(10),
      finColacion: hoursAgo(9.5),
      phase: "Laborando",
      scheduledHours: 12,
    });
    await seed({ date: today(), phase: null });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE");

    expect(result.action).toBe("SALIDA");
    expect(result.record.id).toBe(night.id);
  });

  it("AC5: turno nocturno pauteado de 13h cierra limpio (umbral contra pauta)", async () => {
    const night = await seed({
      date: yesterday(),
      entrada: hoursAgo(13),
      inicioColacion: hoursAgo(9),
      finColacion: hoursAgo(8.5),
      phase: "Laborando",
      scheduledHours: 12,
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(result.record.id).toBe(night.id);
    expect(result.record.status).toBe("Completado");
  });

  it("AC5/AC6: exceso real registra la salida en anomalía y luego permite reingresar", async () => {
    const night = await seed({
      date: yesterday(),
      entrada: hoursAgo(16),
      inicioColacion: hoursAgo(10),
      finColacion: hoursAgo(9.5),
      phase: "Laborando",
      scheduledHours: 12,
    });

    const out = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(out.action).toBe("SALIDA");
    expect(out.record.id).toBe(night.id);
    expect(out.record.status).toBe("AnomaliaManual");
    expect(out.record.salida).not.toBeNull();

    // La anomalía no bloquea: la entrada siguiente abre registro de hoy.
    // Se retrocede la salida 20s para no disparar el cooldown de 15s.
    await prisma.timeRecord.update({
      where: { id: night.id },
      data: { salida: new Date(Date.now() - 20_000).toISOString() },
    });
    const reentry = await PunchService.handlePunch(
      mockReq,
      testEmployeeId,
      "TEST_SUITE",
      "entrada",
    );
    expect(reentry.action).toBe("ENTRADA");
    expect(reentry.record.date).toBe(today());
  });

  it("AC7: anomalía abierta sin salida no bloquea una entrada nueva", async () => {
    const anomaly = await seed({
      date: today(),
      entrada: hoursAgo(3),
      phase: "AnomaliaManual",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada");

    expect(result.action).toBe("ENTRADA");
    expect(result.record.id).not.toBe(anomaly.id);
    const kept = await prisma.timeRecord.findUnique({ where: { id: anomaly.id } });
    expect(kept?.phase).toBe("AnomaliaManual");
    expect(kept?.salida).toBeNull();
  });

  it("AC7b: la salida forzada cierra la anomalía abierta sobre su propia fila", async () => {
    const anomaly = await seed({
      date: today(),
      entrada: hoursAgo(3),
      phase: "AnomaliaManual",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "salida");

    expect(result.action).toBe("SALIDA");
    expect(result.record.id).toBe(anomaly.id);
    expect(result.record.salida).not.toBeNull();
  });

  it("AC8: entrada forzada con jornada abierta sigue rechazada", async () => {
    await seed({
      date: today(),
      entrada: hoursAgo(2),
      phase: "Laborando",
    });

    await expect(
      PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE", "entrada"),
    ).rejects.toThrow("ALREADY_PUNCHED_IN");
  });

  it("AC8b: la secuencia automática sobre jornada abierta se conserva", async () => {
    const open = await seed({
      date: today(),
      entrada: hoursAgo(2),
      phase: "Laborando",
    });

    const result = await PunchService.handlePunch(mockReq, testEmployeeId, "TEST_SUITE");

    expect(result.action).toBe("INICIO_COLACION");
    expect(result.record.id).toBe(open.id);
  });
});
