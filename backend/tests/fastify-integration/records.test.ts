import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import ExcelJS from "exceljs";
import { createFastifyRuntime } from "../../src/fastify/runtime";
import { prismaDirect } from "../../src/services/db";
import { AuthService } from "../../src/services/AuthService";
import { EmailService } from "../../src/services/EmailService";
import { SocketService } from "../../src/services/socketService";
import { TimeRecordService } from "../../src/services/TimeRecordService";
import { timeRecordIntegrityService } from "../../src/services/timeRecordIntegrityService";
import { getChileDateISO, getRollingAccountingCutoffChile } from "../../src/utils/timeUtils";
import { assertConnectedToTestDb, resetIntegrationDb } from "../integration/_support/testDb";
import { httpClient } from "./_support/http";
import { readFileSync } from "node:fs";

// Spec 139: conformance runtime↔contrato — las respuestas de registros solo
// deben emitir claves declaradas en swagger.json (y ninguna integrity*).
const swaggerSpec = JSON.parse(
  readFileSync(new URL("../../docs/swagger.json", import.meta.url), "utf8"),
) as { components: { schemas: Record<string, { properties?: Record<string, unknown> }> } };
const declaredKeys = (schema: string) =>
  new Set(Object.keys(swaggerSpec.components.schemas[schema]?.properties ?? {}));
const recordContractKeys = declaredKeys("AttendanceRecordResponse");
const listContractKeys = declaredKeys("TimeRecordListResponse");
const punchContractKeys = declaredKeys("PunchResponse");
const expectConformsTo = (body: unknown, declared: Set<string>) => {
  expect(Object.keys(body as Record<string, unknown>).filter((key) => !declared.has(key))).toEqual(
    [],
  );
};
let fastify: FastifyInstance, token: string, actorId: string;
const employee = {
  id: "records-emp",
  name: "Record Employee",
  rut: "12345678-9",
  position: "Operator",
  area: "Ops",
  workdayType: "Artículo 22",
};
const events = () =>
  vi.mocked(SocketService.emit).mock.calls.filter(([event]) => event.startsWith("timeRecord:"));
const today = () => getChileDateISO(new Date());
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
  await prismaDirect.employee.create({ data: employee });
  const actor = await prismaDirect.user.create({
    data: {
      username: "records-admin",
      role: "Super_Administrador",
      passwordHash: "test-only",
      employeeId: employee.id,
    },
  });
  actorId = actor.id;
  token = (
    await AuthService.createSession(
      actor.id,
      actor.username,
      actor.role,
      employee.id,
      "record-test",
    )
  ).token;
  vi.spyOn(SocketService, "emit").mockImplementation(() => {});
  vi.spyOn(EmailService.prototype, "notifyTardiness").mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await resetIntegrationDb();
  await fastify.close();
});

describe("Spec 014 records on Fastify", () => {
  const http = httpClient(
    () => fastify,
    () => token,
  );
  const write = (extra: Record<string, unknown> = {}) => ({
    employeeId: employee.id,
    employeeName: employee.name,
    employeeWorkdayType: employee.workdayType,
    employeeArea: employee.area,
    employeePosition: employee.position,
    date: today(),
    status: "Ausente",
    ...extra,
  });
  it("creates without id, reuses employee/day, lists metadata and verifies its integrity", async () => {
    const created = await http("POST", "/api/records", write());
    expect(created.status).toBe(200);
    expect(typeof created.body.id).toBe("string");
    // Spec 134: el save retorna la fila cruda con ejes declarados (Ausente = sin ejes).
    expect(created.body).toMatchObject({ phase: null, absenceKind: null, reviewReason: null });
    // Spec 139: conformancia con el contrato declarado (sin campos integrity*).
    expect([...recordContractKeys].some((key) => key.startsWith("integrity"))).toBe(false);
    expectConformsTo(created.body, recordContractKeys);
    const reused = await http("POST", "/api/records", write({ status: "Vacaciones" }));
    expect(reused.status).toBe(200);
    expect(reused.body.id).toBe(created.body.id);
    expect(await prismaDirect.timeRecord.count()).toBe(1);
    const list = await http("GET", `/api/records?employeeId=${employee.id}&page=1&pageSize=10`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      employeeId: employee.id,
      syncStatus: "synced",
      // Spec 134: la lista enriquecida expone los ejes persistidos (reuso Vacaciones).
      phase: null,
      absenceKind: "Vacaciones",
      reviewReason: null,
    });
    expectConformsTo(list.body, listContractKeys);
    expectConformsTo(list.body.data[0], recordContractKeys);
    const verified = await http(
      "GET",
      `/api/records/integrity/verify?employeeId=${employee.id}&from=${today()}&to=${today()}`,
    );
    expect(verified.status).toBe(200);
    expect(verified.body.summary).toMatchObject({ checkedCount: 1, brokenCount: 0 });
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: created.body.id } }))
        .integrityHash,
    ).toBeTruthy();
  });
  it("filters by canonical axes phase/absenceKind/reviewReason (spec 145)", async () => {
    const base = {
      employeeId: employee.id,
      employeeName: employee.name,
      employeeArea: employee.area,
      employeeWorkdayType: employee.workdayType,
      employeePosition: employee.position,
      date: "2026-10-01",
    };
    await prismaDirect.timeRecord.createMany({
      data: [
        { ...base, id: "axis-completed", phase: "Completado" },
        {
          ...base,
          id: "axis-break",
          phase: "AnomaliaManual",
          reviewReason: "BREAK_INCOMPLETE",
        },
        { ...base, id: "axis-vacation", phase: null, absenceKind: "Vacaciones" },
        { ...base, id: "axis-null" },
      ],
    });
    const idsOf = async (query: string) => {
      const res = await http("GET", `/api/records?employeeId=${employee.id}&${query}`);
      expect(res.status).toBe(200);
      return res.body.data.map((row: { id: string }) => row.id).sort();
    };
    expect(await idsOf("phase=Completado")).toEqual(["axis-completed"]);
    expect(await idsOf("absenceKind=Vacaciones")).toEqual(["axis-vacation"]);
    expect(await idsOf("reviewReason=BREAK_INCOMPLETE")).toEqual(["axis-break"]);
    expect(await idsOf("phase=AnomaliaManual&reviewReason=BREAK_INCOMPLETE")).toEqual([
      "axis-break",
    ]);
    // Valor fuera de vocabulario: el schema de query lo rechaza.
    expect((await http("GET", "/api/records?phase=Nope")).status).toBe(400);
    expect((await http("GET", "/api/records?absenceKind=Licencia%20Medica")).status).toBe(400);
  });
  it("verifies real predecessors when dates are interleaved and detects a changed record", async () => {
    const rows = [
      { id: "chain-a", date: "2026-01-01", createdAt: new Date("2026-01-01T00:00:00Z") },
      { id: "chain-b", date: "2026-03-01", createdAt: new Date("2026-01-02T00:00:00Z") },
      { id: "chain-c", date: "2026-02-01", createdAt: new Date("2026-01-03T00:00:00Z") },
      { id: "chain-d", date: "2026-03-02", createdAt: new Date("2026-01-04T00:00:00Z") },
    ];
    for (const row of rows) {
      await prismaDirect.timeRecord.create({
        data: {
          ...row,
          employeeId: employee.id,
          employeeName: employee.name,
          phase: "Completado",
        },
      });
      await timeRecordIntegrityService.sealAfterMutation(prismaDirect, employee.id, row.id, {
        skipAudit: true,
      });
    }
    const url = `/api/records/integrity/verify?employeeId=${employee.id}&from=2026-03-01&to=2026-03-02`;
    const verified = await http("GET", url);
    expect(verified.status).toBe(200);
    expect(verified.body.summary).toMatchObject({ checkedCount: 2, brokenCount: 0 });
    await prismaDirect.timeRecord.update({
      where: { id: "chain-d" },
      data: { phase: null, absenceKind: null },
    });
    const altered = await http("GET", url);
    expect(altered.status).toBe(200);
    expect(altered.body.summary).toMatchObject({ checkedCount: 2, brokenCount: 1 });
    expect(altered.body.broken).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ recordId: "chain-d", reason: "HASH_MISMATCH" }),
      ]),
    );
  });
  it("uses persisted Usuario association for punch and rejects forced cooldown and missing employee", async () => {
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    const response = await http("POST", "/api/records/punch", {
      employeeId: "forged",
      forcedType: "entrada",
      source: "TEST",
    });
    expect(response.status).toBe(200);
    expect(response.body.action).toBe("ENTRADA");
    expect(response.body.record.employeeId).toBe(employee.id);
    expect(
      (await http("POST", "/api/records/punch", { employeeId: "forged", forcedType: "salida" }))
        .status,
    ).toBe(429);
    await prismaDirect.user.update({
      where: { id: actorId },
      data: { role: "Administrador" },
    });
    expect((await http("POST", "/api/records/punch", { employeeId: "missing" })).status).toBe(404);
  });
  it("spec 142: el permiso especial no bloquea el punch pero la licencia de día completo sí", async () => {
    await prismaDirect.leaveRecord.create({
      data: {
        employeeId: employee.id,
        type: "Permiso Especial",
        startDate: today(),
        endDate: today(),
      },
    });
    const allowed = await http("POST", "/api/records/punch", {
      employeeId: employee.id,
      forcedType: "entrada",
    });
    expect(allowed.status).toBe(200);
    expect(allowed.body.action).toBe("ENTRADA");

    await prismaDirect.leaveRecord.create({
      data: {
        employeeId: employee.id,
        type: "Licencia Médica",
        startDate: today(),
        endDate: today(),
      },
    });
    // Backdate para no disparar el cooldown anti-doble-marcaje (15s).
    await prismaDirect.timeRecord.update({
      where: { id: allowed.body.record.id },
      data: { entrada: new Date(Date.now() - 20_000).toISOString() },
    });
    const blocked = await http("POST", "/api/records/punch", {
      employeeId: employee.id,
      forcedType: "salida",
    });
    expect(blocked.status).toBe(400);
    expect(JSON.stringify(blocked.body)).toContain("licencia");
  });
  it("allows Supervisor to read but denies record and punch mutations", async () => {
    const created = await http("POST", "/api/records", write());
    expect(created.status).toBe(200);
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Supervisor" } });
    expect((await http("GET", "/api/records")).status).toBe(200);
    expect(
      (
        await http(
          "GET",
          `/api/records/export?format=csv&startDate=${today()}&endDate=${today()}`,
          undefined,
          token,
          true,
        )
      ).status,
    ).toBe(200);
    expect((await http("POST", "/api/admin/trigger-autoclose", {})).status).toBe(403);
    expect(
      (
        await http("POST", `/api/records/${created.body.id}/resolve-anomaly`, {
          resolution: "ABSENCE_MARK",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await http(
          "GET",
          `/api/records/integrity/verify?employeeId=${employee.id}&from=${today()}&to=${today()}`,
        )
      ).status,
    ).toBe(200);
    expect((await http("POST", "/api/records/punch", { employeeId: employee.id })).status).toBe(
      403,
    );
    expect((await http("POST", "/api/records", write())).status).toBe(403);
    expect((await http("POST", "/api/records/bulk", [write()])).status).toBe(403);
    expect((await http("POST", "/api/records/auto-close", {})).status).toBe(403);
    expect((await http("DELETE", `/api/records/${created.body.id}`)).status).toBe(403);
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: created.body.id } }))
        .isDeleted,
    ).toBe(false);
  });
  it("serializes concurrent entry punches with one row and a valid chain", async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        http("POST", "/api/records/punch", { employeeId: employee.id, forcedType: "entrada" }),
      ),
    );
    expect(responses.filter((res) => res.status === 200)).toHaveLength(1);
    expect(responses.every((res) => [200, 400, 429].includes(res.status))).toBe(true);
    expect(await prismaDirect.timeRecord.count({ where: { employeeId: employee.id } })).toBe(1);
    expect(events()).toHaveLength(1);
  });
  it("checks locked date at the end of 51 rows and validates full batch before writes", async () => {
    const rows = Array.from({ length: 50 }, (_, index) => write({ id: `record-${index}` }));
    const older = "2020-01-01";
    expect(
      (await http("POST", "/api/records/bulk", [...rows, write({ date: older })])).status,
    ).toBe(403);
    expect(
      (await http("POST", "/api/records/bulk", [...rows, write({ employeeId: "" })])).status,
    ).toBe(400);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
    expect(events()).toHaveLength(0);
    const valid = await http("POST", "/api/records/bulk", [write({ id: "valid-bulk" })]);
    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({ success: true, count: 1 });
    expect(events()[0]).toEqual(["timeRecord:batch_created", { count: 1 }]);
  });
  it("rolls back the entire batch and its audit when row 51 conflicts, then commits a valid batch", async () => {
    const rows = Array.from({ length: 51 }, (_, index) => write({ id: `atomic-${index}` }));
    rows[50] = write({ id: "atomic-0" });
    const failed = await http("POST", "/api/records/bulk", rows);
    expect(failed.status).toBe(409);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
    expect(await prismaDirect.auditLog.count({ where: { action: "CARGA_MASIVA_MARCAJES" } })).toBe(
      0,
    );
    expect(
      await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_HASH_CREATED" } }),
    ).toBe(0);
    expect(events()).toHaveLength(0);

    rows[50] = write({ id: "atomic-50" });
    const success = await http("POST", "/api/records/bulk", rows);
    expect(success.status).toBe(200);
    expect(success.body).toEqual({ success: true, count: 51 });
    expect(await prismaDirect.timeRecord.count()).toBe(51);
    expect(await prismaDirect.auditLog.count({ where: { action: "CARGA_MASIVA_MARCAJES" } })).toBe(
      1,
    );
    expect(
      await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_HASH_CREATED" } }),
    ).toBe(51);
    const verified = await http(
      "GET",
      `/api/records/integrity/verify?employeeId=${employee.id}&from=${today()}&to=${today()}`,
    );
    expect(verified.status).toBe(200);
    expect(verified.body.summary).toMatchObject({ checkedCount: 51, brokenCount: 0 });
  });
  it("rejects batches exceeding 500 rows without persisting or auditing", async () => {
    const rows = Array.from({ length: 501 }, (_, index) => write({ id: `limit-${index}` }));
    expect((await http("POST", "/api/records/bulk", rows)).status).toBe(400);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
    expect(
      await prismaDirect.auditLog.count({
        where: { action: { in: ["TIME_RECORD_HASH_CREATED", "CARGA_MASIVA_MARCAJES"] } },
      }),
    ).toBe(0);
  });
  it("accepts the maximum batch across 500 employees with complete audit", async () => {
    const employees = Array.from({ length: 500 }, (_, index) => ({
      ...employee,
      id: `bulk-employee-${index}`,
      rut: `${String(30000000 + index)}-1`,
    }));
    await prismaDirect.employee.createMany({ data: employees });
    const rows = employees.map((item, index) =>
      write({ id: `bulk-maximum-${index}`, employeeId: item.id }),
    );
    const response = await http("POST", "/api/records/bulk", rows);
    expect(response.status).toBe(200);
    expect(response.body.count).toBe(500);
    expect(await prismaDirect.timeRecord.count()).toBe(500);
    expect(
      await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_HASH_CREATED" } }),
    ).toBe(500);
  }, 60000);
  it("preserves scoped list/export, date-range validation and no-association denial", async () => {
    await http("POST", "/api/records", write());
    await prismaDirect.employee.create({ data: { ...employee, id: "other", rut: "22222222-2" } });
    await http("POST", "/api/records", write({ employeeId: "other", employeeName: "Other" }));
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    const list = await http("GET", "/api/records?employeeId=other");
    expect(list.body.data.map((row: { employeeId: string }) => row.employeeId)).toEqual([
      employee.id,
    ]);
    const json = await http(
      "GET",
      `/api/records/export?startDate=${today()}&endDate=${today()}&employeeId=other`,
    );
    expect(json.status).toBe(200);
    expect(json.body.map((row: { employeeId: string }) => row.employeeId)).toEqual([employee.id]);
    expect((await http("GET", "/api/records/export")).status).toBe(400);
    await prismaDirect.user.update({ where: { id: actorId }, data: { employeeId: null } });
    expect((await http("GET", "/api/records")).status).toBe(403);
    expect((await http("POST", "/api/records/punch", { employeeId: "forged" })).status).toBe(403);
    expect(
      (await http("GET", `/api/records/export?startDate=${today()}&endDate=${today()}`)).status,
    ).toBe(403);
  });
  it("resolves anomaly, rejects invalid resolution and soft-deletes with 204/tombstone", async () => {
    const created = await http("POST", "/api/records", write({ status: "AnomaliaManual" }));
    expect(created.status).toBe(200);
    expect(
      (
        await http("POST", `/api/records/${created.body.id}/resolve-anomaly`, {
          resolution: "invalid",
        })
      ).status,
    ).toBe(400);
    const resolved = await http("POST", `/api/records/${created.body.id}/resolve-anomaly`, {
      resolution: "ABSENCE_MARK",
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe("Ausente");
    vi.mocked(SocketService.emit).mockClear();
    const deleted = await http("DELETE", `/api/records/${created.body.id}`);
    expect(deleted.status).toBe(204);
    expect(deleted.text).toBe("");
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: created.body.id } }))
        .isDeleted,
    ).toBe(true);
    expect(events()).toEqual([["timeRecord:deleted", { id: created.body.id }]]);
    expect((await http("DELETE", "/api/records/missing")).status).toBe(404);
  });
  it("persists spec 130 day-state columns on create, punch and anomaly resolution", async () => {
    const anomalyJustification = JSON.stringify({
      type: "SYSTEM_ANOMALY",
      reason: "AUTO_CLOSE_EXCEEDED_14H",
    });
    const created = await http(
      "POST",
      "/api/records",
      write({ status: "AnomaliaManual", justification: anomalyJustification }),
    );
    expect(created.status).toBe(200);
    const anomalyRow = await prismaDirect.timeRecord.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(anomalyRow).toMatchObject({
      phase: "AnomaliaManual",
      absenceKind: null,
      reviewReason: "EXCEEDED_14H",
    });

    const entry = await http("POST", "/api/records/punch", {
      employeeId: employee.id,
      forcedType: "entrada",
    });
    expect(entry.status).toBe(200);
    // Spec 141: la anomalía no bloquea ni es reutilizada — la entrada abre un
    // registro nuevo y la fila anómala queda intacta para su resolución.
    const punchedId = entry.body.record.id as string;
    expect(punchedId).not.toBe(created.body.id);
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: punchedId } }),
    ).toMatchObject({ phase: "Laborando", reviewReason: null });
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: created.body.id } }),
    ).toMatchObject({ phase: "AnomaliaManual", reviewReason: "EXCEEDED_14H" });

    await prismaDirect.timeRecord.update({
      where: { id: punchedId },
      data: { entrada: new Date(Date.now() - 20_000).toISOString() },
    });
    const exit = await http("POST", "/api/records/punch", {
      employeeId: employee.id,
      forcedType: "salida",
    });
    expect(exit.status).toBe(200);
    // Spec 134: el punch retorna registro enriquecido con ejes + status computado.
    expect(exit.body.record).toMatchObject({
      phase: "Completado",
      absenceKind: null,
      status: "Completado",
    });
    expectConformsTo(exit.body, punchContractKeys);
    expectConformsTo(exit.body.record, recordContractKeys);
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: punchedId } }),
    ).toMatchObject({ phase: "Completado", absenceKind: null });

    // El upsert reutiliza la fila del día más reciente (updatedAt desc).
    const vacation = await http("POST", "/api/records", write({ status: "Vacaciones" }));
    expect(vacation.status).toBe(200);
    expect(vacation.body.id).toBe(punchedId);
    expect(vacation.body).toMatchObject({ phase: null, absenceKind: "Vacaciones" });
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: punchedId } }),
    ).toMatchObject({ phase: null, absenceKind: "Vacaciones" });

    const resolved = await http("POST", `/api/records/${created.body.id}/resolve-anomaly`, {
      resolution: "PERMIT_MARK",
    });
    expect(resolved.status).toBe(200);
    // Spec 134: resolve-anomaly retorna la fila con resolución por ejes (resolvedAt ISO).
    expect(resolved.body).toMatchObject({
      phase: null,
      absenceKind: "PermisoEspecial",
      resolution: "PERMIT_MARK",
      resolvedBy: "records-admin",
    });
    expect(typeof resolved.body.resolvedAt).toBe("string");
    expectConformsTo(resolved.body, recordContractKeys);
    const resolvedRow = await prismaDirect.timeRecord.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(resolvedRow).toMatchObject({
      phase: null,
      absenceKind: "PermisoEspecial",
      reviewReason: null,
      resolution: "PERMIT_MARK",
      resolvedBy: "records-admin",
    });
    expect(resolvedRow.resolvedAt).toBeInstanceOf(Date);
  });
  it("preserves auto-close ignored body and accounting lock on create/delete/punch", async () => {
    const res = await http("POST", "/api/records/auto-close", { ignored: true });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, closedCount: 0 });
    const created = await http("POST", "/api/records", write());
    await prismaDirect.systemConfig.create({
      data: { key: "accounting_lock_date", value: JSON.stringify(today()) },
    });
    expect((await http("POST", "/api/records", write())).status).toBe(403);
    expect((await http("POST", "/api/records/punch", { employeeId: employee.id })).status).toBe(
      403,
    );
    expect((await http("DELETE", `/api/records/${created.body.id}`)).status).toBe(403);
  });
  it("blocks anomaly resolution inside a locked period (spec 150)", async () => {
    const created = await http("POST", "/api/records", write());
    expect(created.status).toBe(200);
    await prismaDirect.systemConfig.create({
      data: { key: "accounting_lock_date", value: JSON.stringify(today()) },
    });
    const resolved = await http("POST", `/api/records/${created.body.id}/resolve-anomaly`, {
      resolution: "PERMIT_MARK",
    });
    expect(resolved.status).toBe(403);
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: created.body.id } }),
    ).toMatchObject({ resolution: null });
    const virtual = await http(
      "POST",
      `/api/records/MISSING-${employee.id}-${today()}/resolve-anomaly`,
      { resolution: "ABSENCE_MARK" },
    );
    expect(virtual.status).toBe(403);
  });
  it("rechecks accounting closure inside the save transaction (spec 150)", async () => {
    const original = TimeRecordService.isRecordLocked.bind(TimeRecordService);
    let first = true;
    vi.spyOn(TimeRecordService, "isRecordLocked").mockImplementation(async (date, tx) => {
      const locked = await original(date, tx);
      if (first && !tx) {
        first = false;
        await prismaDirect.systemConfig.create({
          data: { key: "accounting_lock_date", value: JSON.stringify(today()) },
        });
      }
      return locked;
    });
    const result = await http("POST", "/api/records", write());
    expect(result.status).toBe(403);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
  });
  it("auto-close honors pauta threshold and skips locked periods (spec 150)", async () => {
    await prismaDirect.shiftPattern.create({
      data: {
        id: "spec150-pattern",
        name: "Spec150 12h",
        cycleLengthDays: 7,
        dailySchedules: JSON.stringify(
          Array.from({ length: 7 }, (_, dayIndex) => ({
            dayIndex,
            startTime: "08:00",
            endTime: "20:00",
            isOffDay: false,
            hasColacion: false,
            colacionMinutes: 0,
            hours: 12,
          })),
        ),
        color: "#000000",
        worksOnHolidays: false,
      },
    });
    async function seedEmployee(suffix: string) {
      const emp = await prismaDirect.employee.create({
        data: {
          id: `spec150-${suffix}`,
          name: `Spec150 ${suffix}`,
          rut: `spec150-${suffix}-rut`,
          position: "Operator",
          area: "Ops",
          workdayType: "Ordinaria",
          status: "Activo",
        },
      });
      await prismaDirect.assignedShift.create({
        data: {
          id: `spec150-${suffix}-shift`,
          employeeId: emp.id,
          shiftPatternId: "spec150-pattern",
          startDate: "2020-01-01",
        },
      });
      return emp;
    }
    const emp15 = await seedEmployee("15h");
    const emp17 = await seedEmployee("17h");
    const empOld = await seedEmployee("old");
    const entryAt = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);
    const laborando = (id: string, employeeId: string, empName: string, ts: Date) =>
      prismaDirect.timeRecord.create({
        data: {
          id,
          employeeId,
          employeeName: empName,
          date: getChileDateISO(ts),
          entrada: ts.toISOString(),
          phase: "Laborando",
        },
      });
    const recent15 = await laborando("spec150-15-record", emp15.id, emp15.name, entryAt(15));
    const recent17 = await laborando("spec150-17-record", emp17.id, emp17.name, entryAt(17));
    const lockedDate = getRollingAccountingCutoffChile();
    const old = await prismaDirect.timeRecord.create({
      data: {
        id: "spec150-old-record",
        employeeId: empOld.id,
        employeeName: empOld.name,
        date: lockedDate,
        entrada: `${lockedDate}T08:00:00.000Z`,
        phase: "Laborando",
      },
    });

    const res = await http("POST", "/api/records/auto-close", {});
    expect(res.status).toBe(200);
    expect(res.body.closedCount).toBe(1);
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: recent15.id } })).phase,
    ).toBe("Laborando");
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: recent17.id } })).phase,
    ).toBe("AnomaliaManual");
    expect((await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: old.id } })).phase).toBe(
      "Laborando",
    );

    // El punch tampoco muta la jornada bloqueada al descartarla por vencida.
    const punch = await http("POST", "/api/records/punch", {
      employeeId: empOld.id,
      forcedType: "entrada",
    });
    expect(punch.status).toBe(200);
    expect((await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: old.id } })).phase).toBe(
      "Laborando",
    );
  });
  it.each(["csv", "xml", "excel"] as const)(
    "exports scoped usable %s using real cursors",
    async (format) => {
      await http("POST", "/api/records", write());
      await prismaDirect.employee.create({
        data: { ...employee, id: "export-other", rut: "22222222-2" },
      });
      await http(
        "POST",
        "/api/records",
        write({ employeeId: "export-other", employeeName: "Private Other" }),
      );
      await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
      const response = await http(
        "GET",
        `/api/records/export?startDate=${today()}&endDate=${today()}&format=${format}&employeeId=export-other`,
        undefined,
        token,
        true,
      );
      expect(response.status).toBe(200);
      expect(response.headers["content-disposition"]).toContain(`_${today()}_${today()}.`);
      if (format === "excel") {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(response.bytes as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
        const sheet = workbook.getWorksheet("Registros")!;
        expect(sheet.rowCount).toBe(2);
        expect(JSON.stringify(sheet.getRow(2).values)).toContain(employee.name);
        expect(JSON.stringify(sheet.getRow(2).values)).not.toContain("Private Other");
      } else {
        expect(response.bytes.toString()).toContain(employee.id);
        expect(response.bytes.toString()).not.toContain("export-other");
      }
    },
  );
  it("limits indicators to requested records and exposes no unrelated audit details", async () => {
    const record = await http("POST", "/api/records", write());
    expect(record.status).toBe(200);
    const recordId = record.body.id as string;
    await prismaDirect.auditLog.create({
      data: {
        actorUsername: "editor",
        action: "TIME_RECORD_EDITED",
        details: {
          recordId,
          oldValue: { entrada: "08:00" },
          newValue: { entrada: "09:00" },
          secret: "not exposed",
        },
      },
    });
    await prismaDirect.correctionRequest.create({
      data: {
        employeeId: employee.id,
        timeRecordId: recordId,
        recordField: "entrada",
        originalValue: "08:00",
        requestedValue: "09:00",
        reason: "private reason",
        status: "pending",
      },
    });
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Supervisor" } });
    const result = await http("GET", `/api/records/indicators?ids=${encodeURIComponent(recordId)}`);
    expect(result.status).toBe(200);
    expect(result.body.edits).toHaveLength(1);
    expect(result.body.edits[0].details).toMatchObject({
      recordId,
      fieldEdited: "entrada",
      oldValue: "08:00",
    });
    expect(JSON.stringify(result.body)).not.toContain("not exposed");
    expect(JSON.stringify(result.body)).not.toContain("private reason");
    expect(result.body.pending).toHaveLength(1);
    const unrelated = await http("GET", "/api/records/indicators?ids=missing");
    expect(unrelated.body).toEqual({ edits: [], pending: [] });
    const tooMany = Array.from({ length: 101 }, (_, index) => `r${index}`).join(",");
    expect((await http("GET", `/api/records/indicators?ids=${tooMany}`)).status).toBe(400);
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Reloj_Control" } });
    expect(
      (await http("GET", `/api/records/indicators?ids=${encodeURIComponent(recordId)}`)).status,
    ).toBe(200);
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    expect(
      (await http("GET", `/api/records/indicators?ids=${encodeURIComponent(recordId)}`)).status,
    ).toBe(403);
  });
  it("rechecks accounting closure inside the batch transaction", async () => {
    const original = TimeRecordService.isRecordLocked.bind(TimeRecordService);
    let first = true;
    vi.spyOn(TimeRecordService, "isRecordLocked").mockImplementation(async (date, tx) => {
      const locked = await original(date, tx);
      if (first && !tx) {
        first = false;
        await prismaDirect.systemConfig.create({
          data: { key: "accounting_lock_date", value: JSON.stringify(today()) },
        });
      }
      return locked;
    });
    const result = await http("POST", "/api/records/bulk", [write()]);
    expect(result.status).toBe(403);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
  });
  it("validates integrity limit and reports truncation", async () => {
    const yesterday = getChileDateISO(new Date(Date.now() - 86400000));
    expect((await http("POST", "/api/records", write({ date: yesterday }))).status).toBe(200);
    expect((await http("POST", "/api/records", write())).status).toBe(200);
    const query = `employeeId=${employee.id}&from=${yesterday}&to=${today()}`;
    const limited = await http("GET", `/api/records/integrity/verify?${query}&limit=1`);
    expect(limited.status).toBe(200);
    expect(limited.body.summary).toMatchObject({ checkedCount: 1, truncated: true });
    const all = await http("GET", `/api/records/integrity/verify?${query}&limit=2`);
    expect(all.body.summary).toMatchObject({ checkedCount: 2, truncated: false });
    expect((await http("GET", `/api/records/integrity/verify?${query}&limit=invalid`)).status).toBe(
      400,
    );
    expect((await http("GET", `/api/records/integrity/verify?${query}&limit=0`)).status).toBe(400);
  });
  it.each([
    ["POST", "/api/records", { employeeId: "e", date: "2026-10-06" }],
    ["POST", "/api/records/bulk", []],
    ["POST", "/api/records/auto-close", undefined],
    ["GET", "/api/records/integrity/verify?employeeId=e&from=2026-10-01&to=2026-10-06", undefined],
    ["POST", "/api/records/missing/resolve-anomaly", { resolution: "ABSENCE_MARK" }],
    ["DELETE", "/api/records/missing", undefined],
  ] as const)(
    "denies admin route %s %s using persisted role before effects",
    async (method, url, body) => {
      expect((await http(method, url, body, null)).status).toBe(401);
      await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
      expect((await http(method, url, body)).status).toBe(403);
      expect(await prismaDirect.timeRecord.count()).toBe(0);
      expect(events()).toHaveLength(0);
    },
  );
});
