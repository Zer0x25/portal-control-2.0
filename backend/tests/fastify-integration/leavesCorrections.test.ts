import { timeRecordIntegrityService } from "../../src/services/timeRecordIntegrityService";
import jwt from "jsonwebtoken";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createFastifyRuntime } from "../../src/fastify/runtime";
import { prismaDirect } from "../../src/services/db";
import { AuthService } from "../../src/services/AuthService";
import { SocketService } from "../../src/services/socketService";
import {
  getChileDateISO,
  addBusinessDaysChile,
  getRollingAccountingCutoffChile,
} from "../../src/utils/timeUtils";
import { assertConnectedToTestDb, resetIntegrationDb } from "../integration/_support/testDb";
import { httpClient } from "./_support/http";
let fastify: FastifyInstance, token: string, actorId: string;
const employee = {
  id: "absence-emp",
  name: "Absence Employee",
  rut: "12345678-9",
  position: "Operator",
  area: "Ops",
  workdayType: "Normal",
};
const today = () => getChileDateISO(new Date());
const date = (offset: number) => addBusinessDaysChile(today(), offset);
// Corrections cannot point to the future (spec 030). A fixed same-day UTC hour is future
// for part of the day, so clamp it to the past while keeping entrada < salida.
const pastToday = (hourUtc: string, minusMs: number) =>
  new Date(
    Math.min(Date.parse(`${today()}T${hourUtc}:00:00.000Z`), Date.now() - 60_000 - minusMs),
  ).toISOString();
const correctionEntrada = () => pastToday("12", 3_600_000);
const correctionSalida = () => pastToday("20", 0);
const leave = (patch = {}) => ({
  employeeId: employee.id,
  type: "Vacaciones",
  startDate: date(1),
  endDate: date(2),
  ...patch,
});
const correction = (patch = {}) => ({
  employeeId: employee.id,
  timeRecordId: "correction-record",
  recordField: "salida",
  currentValue: "",
  requestedValue: correctionSalida(),
  reason: "Missing exit",
  ...patch,
});
async function seedRecord(patch = {}) {
  return prismaDirect.timeRecord.create({
    data: {
      id: "correction-record",
      employeeId: employee.id,
      employeeName: employee.name,
      employeeWorkdayType: "Normal",
      date: today(),
      entrada: correctionEntrada(),
      phase: "AnomaliaManual",
      ...patch,
    },
  });
}
async function seedRequest(patch = {}) {
  await seedRecord();
  return prismaDirect.correctionRequest.create({
    data: {
      id: "correction-request",
      employeeId: employee.id,
      timeRecordId: "correction-record",
      recordField: "salida",
      originalValue: "",
      requestedValue: correctionSalida(),
      reason: "Missing exit",
      ...patch,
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
  await prismaDirect.employee.create({ data: employee });
  const actor = await prismaDirect.user.create({
    data: {
      username: "absence-admin",
      role: "Super_Administrador",
      passwordHash: "test-only",
      employeeId: employee.id,
    },
  });
  actorId = actor.id;
  token = (
    await AuthService.createSession(actor.id, actor.username, actor.role, employee.id, "spec016")
  ).token;
  vi.spyOn(SocketService, "emit").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await resetIntegrationDb();
  await fastify.close();
});
const routes = [
  ["GET", "/api/leaves", true],
  ["POST", "/api/leaves", true],
  ["DELETE", "/api/leaves/missing", true],
  ["GET", "/api/corrections", false],
  ["GET", "/api/corrections/stats", false],
  ["GET", "/api/corrections/missing/history", false],
  ["POST", "/api/corrections", false],
  ["PATCH", "/api/corrections/missing/status", true],
] as const;
describe("Spec 016 leaves/corrections on Fastify", () => {
  const http = httpClient(
    () => fastify,
    () => token,
  );
  it("materializes Chile dates, preserves punched records and seals generated rows", async () => {
    const punched = await seedRecord({ date: date(1), phase: null, absenceKind: null });
    const response = await http(
      "POST",
      "/api/leaves",
      leave({ id: "leave-real", endDate: date(3), extra: "discarded" }),
    );
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      success: true,
      data: { id: "leave-real", startDate: date(1), endDate: date(3) },
    });
    const records = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(records.map((r) => r.date)).toEqual([date(1), date(2), date(3)]);
    expect(records[0]).toMatchObject({
      entrada: punched.entrada,
      phase: null,
      absenceKind: null,
    });
    for (const r of records.slice(1)) {
      expect(r.absenceKind).toBe("Vacaciones");
      expect(r.integrityHash).toBeTruthy();
      expect(JSON.parse(r.justification!)).toMatchObject({ leaveId: "leave-real" });
    }
    expect(SocketService.emit).toHaveBeenCalledWith(
      "leave:updated",
      expect.objectContaining({ id: "leave-real" }),
    );
    const listed = await http("GET", "/api/leaves?page=1&pageSize=5");
    expect(listed.body).toMatchObject({
      success: true,
      meta: { total: 1, page: 1, pageSize: 5, totalPages: 1 },
    });
    expect(listed.body.data[0]).toMatchObject({
      lastModified: expect.any(Number),
      syncStatus: "synced",
      isDeleted: false,
    });
  });
  it("extends leave and archives future unpunched days on deletion while retaining punched precedence", async () => {
    const saved = await http("POST", "/api/leaves", leave({ id: "leave-edit" }));
    expect(saved.status).toBe(201);
    await prismaDirect.timeRecord.updateMany({
      where: { date: date(2) },
      data: { entrada: `${date(2)}T12:00:00.000Z`, phase: null, absenceKind: null },
    });
    expect(
      (await http("POST", "/api/leaves", leave({ id: "leave-edit", endDate: date(3) }))).status,
    ).toBe(201);
    // Extending preserves existing active days instead of archiving the whole range.
    const extendedRows = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(extendedRows.map((r) => r.isDeleted)).toEqual([false, false, false]);
    const deleted = await http("DELETE", "/api/leaves/leave-edit");
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ success: true, message: "Ausencia finalizada" });
    expect(
      await prismaDirect.leaveRecord.findUnique({ where: { id: "leave-edit" } }),
    ).toMatchObject({ isDeleted: true, endDate: date(3) });
    const rows = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(rows.map((r) => r.isDeleted)).toEqual([true, false, true]);
    expect((await http("GET", "/api/leaves?showArchived=true")).body.data).toHaveLength(0);
    const delta = await http("GET", "/api/leaves?showArchived=true&since=1");
    expect(delta.body.data[0].isDeleted).toBe(true);
    expect((await http("DELETE", "/api/leaves/missing")).status).toBe(404);
  });
  it("maps seven-day and immutable/finalized/past-end/archive-protection failures", async () => {
    expect((await http("POST", "/api/leaves", leave({ startDate: date(-8) }))).status).toBe(400);
    await http("POST", "/api/leaves", leave({ id: "leave-rules", startDate: today() }));
    expect(
      (
        await http(
          "POST",
          "/api/leaves",
          leave({ id: "leave-rules", startDate: today(), type: "Otro" }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await http(
          "POST",
          "/api/leaves",
          leave({ id: "leave-rules", startDate: today(), endDate: date(-1) }),
        )
      ).status,
    ).toBe(400);
    await prismaDirect.leaveRecord.create({
      data: {
        id: "archived",
        ...leave({ startDate: date(-2), endDate: date(-1) }),
        createdAt: new Date(Date.now() - 48 * 3600000),
      },
    });
    expect((await http("DELETE", "/api/leaves/archived")).status).toBe(400);
    expect(
      (await http("POST", "/api/leaves", leave({ id: "archived", startDate: date(-2) }))).status,
    ).toBe(400);
    await prismaDirect.leaveRecord.create({
      data: { id: "old", ...leave({ startDate: date(-9), endDate: date(-8) }) },
    });
    expect((await http("DELETE", "/api/leaves/old")).status).toBe(400);
    expect((await http("POST", "/api/leaves", leave({ startDate: "not-a-date" }))).status).toBe(
      400,
    );
  });
  it("rejects overlapping active leave regardless of type", async () => {
    expect((await http("POST", "/api/leaves", leave())).status).toBe(201);
    expect((await http("POST", "/api/leaves", leave({ type: "Permiso Especial" }))).status).toBe(
      409,
    );
    expect(await prismaDirect.leaveRecord.count()).toBe(1);
    expect(await prismaDirect.timeRecord.count()).toBe(2);
  });
  it("reactivates own archived days and reseals them when extending after shortening", async () => {
    await http("POST", "/api/leaves", leave({ id: "extend", endDate: date(3) }));
    expect(
      (await http("POST", "/api/leaves", leave({ id: "extend", endDate: date(1) }))).status,
    ).toBe(201);
    const shortened = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(shortened.map((r) => r.isDeleted)).toEqual([false, true, true]);
    expect(
      (await http("POST", "/api/leaves", leave({ id: "extend", endDate: date(3) }))).status,
    ).toBe(201);
    const extended = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(extended.map((r) => r.isDeleted)).toEqual([false, false, false]);
    expect(extended.every((r) => r.deletedAt === null && !!r.integrityHash)).toBe(true);
    for (const row of extended) {
      const payload = timeRecordIntegrityService.buildCanonicalPayload(row, row.integrityPrevHash);
      expect(row.integrityHash).toBe(timeRecordIntegrityService.computeHash(payload));
    }
  });
  it("rejects inclusive overlaps on extension, permits adjacency and ignores deleted leaves", async () => {
    await http("POST", "/api/leaves", leave({ id: "first", endDate: date(1) }));
    expect(
      (
        await http(
          "POST",
          "/api/leaves",
          leave({ id: "second", startDate: date(2), endDate: date(3) }),
        )
      ).status,
    ).toBe(201);
    expect(
      (await http("POST", "/api/leaves", leave({ id: "first", endDate: date(2) }))).status,
    ).toBe(409);
    expect(
      (await prismaDirect.leaveRecord.findUniqueOrThrow({ where: { id: "first" } })).endDate,
    ).toBe(date(1));
    expect((await http("DELETE", "/api/leaves/second")).status).toBe(200);
    expect(
      (await http("POST", "/api/leaves", leave({ id: "first", endDate: date(3) }))).status,
    ).toBe(201);
  });
  it("preserves unrelated manual tombstones and reuses days from deleted leave", async () => {
    await seedRecord({
      date: date(1),
      entrada: null,
      isDeleted: true,
      deletedAt: new Date(),
      justification: "manual",
      phase: "Laborando",
    });
    await http(
      "POST",
      "/api/leaves",
      leave({ id: "removed", startDate: date(2), endDate: date(3) }),
    );
    await http("DELETE", "/api/leaves/removed");
    expect(
      (await http("POST", "/api/leaves", leave({ id: "replacement", endDate: date(3) }))).status,
    ).toBe(201);
    const rows = await prismaDirect.timeRecord.findMany({ orderBy: { date: "asc" } });
    expect(rows.map((r) => r.isDeleted)).toEqual([true, false, false]);
    expect(rows[0]).toMatchObject({ phase: "Laborando", justification: "manual" });
    for (const row of rows.slice(1))
      expect(JSON.parse(row.justification!)).toMatchObject({ leaveId: "replacement" });
  });
  it("serializes concurrent overlapping creates with exactly one winner", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => http("POST", "/api/leaves", leave())),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await prismaDirect.leaveRecord.count()).toBe(1);
    expect(await prismaDirect.timeRecord.count()).toBe(2);
    expect(
      vi.mocked(SocketService.emit).mock.calls.filter(([event]) => event === "leave:updated"),
    ).toHaveLength(1);
  });
  it.each(["inicioColacion", "finColacion", "salida"])(
    "preserves a row with only %s through materialization and deletion",
    async (field) => {
      const record = await seedRecord({
        date: date(1),
        entrada: null,
        [field]: `${date(1)}T12:00:00.000Z`,
        phase: null,
        absenceKind: null,
      });
      await http("POST", "/api/leaves", leave({ id: "punched", endDate: date(1) }));
      await http("DELETE", "/api/leaves/punched");
      expect(await prismaDirect.timeRecord.findUnique({ where: { id: record.id } })).toMatchObject({
        phase: null,
        absenceKind: null,
        isDeleted: false,
        [field]: record[field as keyof typeof record],
      });
    },
  );
  it("rejects inverted/impossible ranges and the old-start limit even with a client id", async () => {
    for (const body of [
      leave({ startDate: date(3), endDate: date(2) }),
      leave({ startDate: "2026-02-30" }),
      leave({ id: "old-client-id", startDate: date(-8) }),
    ]) {
      expect((await http("POST", "/api/leaves", body)).status).toBe(400);
    }
    expect(await prismaDirect.leaveRecord.count()).toBe(0);
    expect(await prismaDirect.timeRecord.count()).toBe(0);
  });
  it("rolls back header, materialization and audit on a record write failure", async () => {
    await prismaDirect.$executeRaw`CREATE FUNCTION test_leave_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'leave write failure'; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_leave_fail BEFORE INSERT ON time_records FOR EACH ROW EXECUTE FUNCTION test_leave_fail()`;
    const before = await prismaDirect.auditLog.count({ where: { category: "DATABASE" } });
    try {
      expect((await http("POST", "/api/leaves", leave())).status).toBe(500);
      expect(await prismaDirect.leaveRecord.count()).toBe(0);
      expect(await prismaDirect.timeRecord.count()).toBe(0);
      expect(await prismaDirect.auditLog.count({ where: { category: "DATABASE" } })).toBe(before);
      expect(SocketService.emit).not.toHaveBeenCalled();
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_leave_fail ON time_records`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_leave_fail()`;
    }
  });
  it.each(["extend", "delete"])(
    "rolls back %s when sealing fails without emitting events",
    async (operation) => {
      await http("POST", "/api/leaves", leave({ id: "atomic" }));
      const header = await prismaDirect.leaveRecord.findUniqueOrThrow({ where: { id: "atomic" } });
      const rows = await prismaDirect.timeRecord.findMany({ orderBy: { id: "asc" } });
      vi.mocked(SocketService.emit).mockClear();
      vi.spyOn(timeRecordIntegrityService, "sealAfterMutation").mockRejectedValueOnce(
        new Error("seal failed"),
      );
      const response =
        operation === "extend"
          ? await http("POST", "/api/leaves", leave({ id: "atomic", endDate: date(3) }))
          : await http("DELETE", "/api/leaves/atomic");
      expect(response.status).toBe(500);
      expect(await prismaDirect.leaveRecord.findUniqueOrThrow({ where: { id: "atomic" } })).toEqual(
        header,
      );
      expect(await prismaDirect.timeRecord.findMany({ orderBy: { id: "asc" } })).toEqual(rows);
      expect(SocketService.emit).not.toHaveBeenCalled();
    },
  );
  it("allows Reloj_Control and Fiscalizador read-only leaves and refuses writes and correction resolution", async () => {
    await http("POST", "/api/leaves", leave({ id: "leave-readonly-target" }));
    for (const role of ["Reloj_Control", "Fiscalizador"] as const) {
      await prismaDirect.user.update({ where: { id: actorId }, data: { role } });
      expect((await http("GET", "/api/leaves")).status).toBe(200);
      expect(
        (await http("POST", "/api/leaves", leave({ startDate: date(5), endDate: date(6) }))).status,
      ).toBe(403);
      expect((await http("DELETE", "/api/leaves/leave-readonly-target")).status).toBe(403);
    }
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Reloj_Control" } });
    expect(
      (
        await http("PATCH", "/api/corrections/missing/status", {
          status: "approved",
          resolvedBy: "actor",
        })
      ).status,
    ).toBe(403);
  });
  it("filters leaves on the server by type and employee search (name/RUT)", async () => {
    const otherEmp = await prismaDirect.employee.create({
      data: {
        id: "search-emp",
        name: "María González",
        rut: "98765432-1",
        position: "Analyst",
        area: "HR",
        workdayType: "Normal",
      },
    });
    await http("POST", "/api/leaves", leave({ id: "l-vac", type: "Vacaciones" }));
    await http(
      "POST",
      "/api/leaves",
      leave({ id: "l-med", employeeId: otherEmp.id, type: "Licencia Médica" }),
    );
    const byType = await http("GET", "/api/leaves?type=Vacaciones");
    expect(byType.status).toBe(200);
    expect(byType.body.data.map((r: { id: string }) => r.id)).toEqual(["l-vac"]);
    const byName = await http("GET", "/api/leaves?search=González");
    expect(byName.status).toBe(200);
    expect(byName.body.data.map((r: { id: string }) => r.id)).toEqual(["l-med"]);
    const byRut = await http("GET", "/api/leaves?search=98765432");
    expect(byRut.status).toBe(200);
    expect(byRut.body.data.map((r: { id: string }) => r.id)).toEqual(["l-med"]);
  });
  it("validates correction input and denies foreign ownership with the exact legacy payload", async () => {
    await seedRecord();
    expect(
      (await http("POST", "/api/corrections", correction({ requestedValue: "07:55" }))).status,
    ).toBe(400);
    expect(
      (await http("POST", "/api/corrections", correction({ recordField: "invalid" }))).status,
    ).toBe(400);
    for (const query of ["limit=abc", "limit=-1", "offset=-1"]) {
      expect((await http("GET", `/api/corrections?${query}`)).status).toBe(400);
    }
    expect((await http("POST", "/api/corrections", correction({ reason: "   " }))).status).toBe(
      400,
    );
    expect(
      (await http("POST", "/api/corrections", correction({ attachment: { name: "x.pdf" } })))
        .status,
    ).toBe(400);
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    const foreign = await http("POST", "/api/corrections", correction({ employeeId: "foreign" }));
    expect(foreign.status).toBe(403);
    expect(foreign.body).toEqual({
      message: "Acceso denegado: Solo puede crear solicitudes para su propio registro.",
    });
    expect(await prismaDirect.correctionRequest.count()).toBe(0);
    const own = await http("POST", "/api/corrections", correction());
    expect(own.status).toBe(201);
    // The server captures the persisted field, including an empty mark.
    expect(own.body).toMatchObject({ status: "pending", originalValue: "" });
    expect(
      await prismaDirect.auditLog.findFirst({ where: { action: "CORRECTION_REQUEST_CREATED" } }),
    ).toMatchObject({ actorUsername: "absence-admin" });
  });
  it("scopes list/stats/history to linked Usuario and returns missing/foreign history errors", async () => {
    const own = await seedRequest();
    await prismaDirect.employee.create({ data: { ...employee, id: "foreign", rut: "22222222-2" } });
    await seedRecord({ id: "external-record", employeeId: "foreign" });
    await prismaDirect.correctionRequest.create({
      data: {
        originalValue: "",
        employeeId: "foreign",
        timeRecordId: "external-record",
        recordField: "entrada",
        requestedValue: `${today()}T12:00:00.000Z`,
        reason: "Foreign",
        status: "pending",
      },
    });
    const foreign = await prismaDirect.correctionRequest.findFirstOrThrow({
      where: { employeeId: "foreign" },
    });
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    const listed = await http("GET", "/api/corrections?limit=1&offset=0&status=pending");
    expect(listed.body).toMatchObject({ total: 1 });
    expect(listed.body.requests).toHaveLength(1);
    expect(listed.body.requests[0]).toMatchObject({
      id: own.id,
      lastModified: expect.any(Number),
      syncStatus: "synced",
    });
    expect((await http("GET", "/api/corrections/stats")).body).toEqual({
      pending: 1,
      approved: 0,
      rejected: 0,
    });
    const history = await http("GET", `/api/corrections/${own.id}/history`);
    expect(history.body.data[0].details.source).toBe("fallback");
    expect((await http("GET", `/api/corrections/${foreign.id}/history`)).status).toBe(403);
    expect((await http("GET", "/api/corrections/missing/history")).status).toBe(404);
  });
  it("annotates locked period in the correction list (spec 150)", async () => {
    const lockedDate = getRollingAccountingCutoffChile();
    await prismaDirect.timeRecord.create({
      data: {
        id: "ac150-locked-record",
        employeeId: employee.id,
        employeeName: employee.name,
        employeeWorkdayType: "Normal",
        date: lockedDate,
        entrada: `${lockedDate}T08:00:00.000Z`,
        phase: "Completado",
      },
    });
    await prismaDirect.correctionRequest.create({
      data: {
        id: "ac150-locked-request",
        employeeId: employee.id,
        timeRecordId: "ac150-locked-record",
        recordField: "entrada",
        originalValue: `${lockedDate}T08:00:00.000Z`,
        requestedValue: `${lockedDate}T07:55:00.000Z`,
        reason: "Locked period",
      },
    });
    const open = await seedRequest();
    const listed = await http("GET", "/api/corrections?status=pending");
    expect(listed.status).toBe(200);
    const byId = new Map(
      (listed.body.requests as Array<Record<string, unknown>>).map((request) => [
        request.id,
        request,
      ]),
    );
    expect(byId.get("ac150-locked-request")).toMatchObject({
      timeRecordDate: lockedDate,
      isRecordLocked: true,
    });
    expect(byId.get(open.id)).toMatchObject({ timeRecordDate: today(), isRecordLocked: false });
  });
  it("paginates equal creation timestamps deterministically without repeating requests", async () => {
    await seedRecord();
    const createdAt = new Date("2020-01-01T12:00:00.000Z");
    await prismaDirect.correctionRequest.createMany({
      data: ["b", "e", "a", "d", "c"].map((suffix) => ({
        id: `tie-${suffix}`,
        employeeId: employee.id,
        timeRecordId: "correction-record",
        recordField: "salida",
        originalValue: "",
        requestedValue: correctionSalida(),
        reason: "Historical request",
        createdAt,
      })),
    });
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    const pages = await Promise.all(
      [0, 2, 4].map((offset) => http("GET", `/api/corrections?limit=2&offset=${offset}`)),
    );
    for (const page of pages) {
      expect(page.status).toBe(200);
      expect(page.body.total).toBe(5);
    }
    const ids = pages.flatMap((page) => page.body.requests.map((r: { id: string }) => r.id));
    expect(ids).toEqual(["tie-e", "tie-d", "tie-c", "tie-b", "tie-a"]);
    expect(new Set(ids).size).toBe(5);
  });
  it("denies reads and creation for Usuario without an employee link", async () => {
    const request = await seedRequest();
    await prismaDirect.user.update({
      where: { id: actorId },
      data: { role: "Usuario", employeeId: null },
    });
    for (const url of [
      "/api/corrections",
      "/api/corrections?since=1",
      "/api/corrections/stats",
      `/api/corrections/${request.id}/history`,
      "/api/corrections/missing/history",
    ]) {
      expect((await http("GET", url)).status).toBe(403);
    }
    expect((await http("POST", "/api/corrections", correction())).status).toBe(403);
    expect(await prismaDirect.correctionRequest.count()).toBe(1);
    expect(SocketService.emit).not.toHaveBeenCalled();
  });
  it.each(["Usuario", "Super_Administrador"])(
    "denies inconsistent record ownership for %s",
    async (role) => {
      await prismaDirect.employee.create({
        data: { ...employee, id: "foreign", rut: "22222222-2" },
      });
      await seedRecord({ employeeId: "foreign" });
      await prismaDirect.user.update({ where: { id: actorId }, data: { role } });
      expect((await http("POST", "/api/corrections", correction())).status).toBe(403);
      expect(await prismaDirect.correctionRequest.count()).toBe(0);
      expect(SocketService.emit).not.toHaveBeenCalled();
      expect(
        await prismaDirect.auditLog.count({ where: { action: "CORRECTION_REQUEST_CREATED" } }),
      ).toBe(0);
    },
  );
  it("rejects missing records without creating requests", async () => {
    expect((await http("POST", "/api/corrections", correction())).status).toBe(404);
    expect(await prismaDirect.correctionRequest.count()).toBe(0);
  });
  it("rejects creation and approval for a deleted time record", async () => {
    const request = await seedRequest();
    await prismaDirect.timeRecord.update({
      where: { id: request.timeRecordId },
      data: { isDeleted: true },
    });
    expect((await http("POST", "/api/corrections", correction())).status).toBe(404);
    expect(
      (
        await http("PATCH", `/api/corrections/${request.id}/status`, {
          status: "approved",
          resolvedBy: "actor",
        })
      ).status,
    ).toBe(404);
    expect(await prismaDirect.correctionRequest.count()).toBe(1);
    expect(
      (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status,
    ).toBe("pending");
    expect(SocketService.emit).not.toHaveBeenCalled();
    expect(await prismaDirect.auditLog.count({ where: { category: "CTRL_HOURS" } })).toBe(0);
  });
  it.each(["audit", "commit"])(
    "rolls back creation and approval when %s fails without emitting events",
    async (failure) => {
      await seedRecord();
      vi.spyOn(SocketService, "emitToAll").mockImplementation(() => {});
      await prismaDirect.$executeRaw`CREATE FUNCTION test_correction_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced correction audit failure'; END; $$`;
      if (failure === "audit") {
        await prismaDirect.$executeRaw`CREATE TRIGGER test_correction_audit_failure BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_correction_audit_failure()`;
      } else {
        await prismaDirect.$executeRaw`CREATE CONSTRAINT TRIGGER test_correction_audit_failure AFTER INSERT ON audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_correction_audit_failure()`;
      }
      try {
        expect((await http("POST", "/api/corrections", correction())).status).toBe(500);
        expect(await prismaDirect.correctionRequest.count()).toBe(0);
        const request = await prismaDirect.correctionRequest.create({
          data: {
            employeeId: employee.id,
            timeRecordId: "correction-record",
            recordField: "salida",
            originalValue: "",
            requestedValue: correctionSalida(),
            reason: "Missing exit",
          },
        });
        expect(
          (
            await http("PATCH", `/api/corrections/${request.id}/status`, {
              status: "approved",
              resolvedBy: "actor",
            })
          ).status,
        ).toBe(500);
        expect(
          (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
            .status,
        ).toBe("pending");
        expect(
          (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: request.timeRecordId } }))
            .salida,
        ).toBeNull();
        expect(await prismaDirect.auditLog.count({ where: { category: "CTRL_HOURS" } })).toBe(0);
        expect(SocketService.emit).not.toHaveBeenCalled();
        expect(SocketService.emitToAll).not.toHaveBeenCalled();
      } finally {
        await prismaDirect.$executeRaw`DROP TRIGGER test_correction_audit_failure ON audit_logs`;
        await prismaDirect.$executeRaw`DROP FUNCTION test_correction_audit_failure()`;
      }
    },
  );
  it("rolls back approval of historical inconsistent ownership", async () => {
    await prismaDirect.employee.create({ data: { ...employee, id: "foreign", rut: "22222222-2" } });
    const request = await seedRequest({ employeeId: "foreign" });
    expect(
      (
        await http("PATCH", `/api/corrections/${request.id}/status`, {
          status: "approved",
          resolvedBy: "actor",
        })
      ).status,
    ).toBe(403);
    expect(
      (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status,
    ).toBe("pending");
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: "correction-record" } }))
        .salida,
    ).toBeNull();
    expect(SocketService.emit).not.toHaveBeenCalled();
    expect(await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_EDITED" } })).toBe(0);
  });
  it("scopes Usuario correction reads/creation to linked employee and denies Kiosk_Employee with 403", async () => {
    const own = await seedRequest();
    await prismaDirect.employee.create({ data: { ...employee, id: "foreign", rut: "22222222-2" } });
    await seedRecord({ id: "foreign-record", employeeId: "foreign" });
    const foreign = await prismaDirect.correctionRequest.create({
      data: {
        employeeId: "foreign",
        timeRecordId: "foreign-record",
        recordField: "salida",
        originalValue: "",
        requestedValue: correction().requestedValue,
        reason: "Foreign",
      },
    });
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    for (const url of ["/api/corrections", "/api/corrections?since=1"]) {
      const listed = await http("GET", url);
      expect(listed.status).toBe(200);
      expect(listed.body.total).toBe(1);
      expect(listed.body.requests.map((r: { id: string }) => r.id)).toEqual([own.id]);
    }
    expect((await http("GET", "/api/corrections/stats")).body).toEqual({
      pending: 1,
      approved: 0,
      rejected: 0,
    });
    expect((await http("GET", `/api/corrections/${own.id}/history`)).status).toBe(200);
    expect((await http("GET", `/api/corrections/${foreign.id}/history`)).status).toBe(403);
    expect(
      (
        await http(
          "POST",
          "/api/corrections",
          correction({ employeeId: "foreign", timeRecordId: "foreign-record" }),
        )
      ).status,
    ).toBe(403);
    expect(
      (await http("POST", "/api/corrections", correction({ timeRecordId: "foreign-record" })))
        .status,
    ).toBe(403);
    expect((await http("POST", "/api/corrections", correction())).status).toBe(409);
    await prismaDirect.user.update({ where: { id: actorId }, data: { employeeId: null } });
    const kioskJti = "lc-kiosk-jti";
    await prismaDirect.verification.create({
      data: {
        id: `kiosk-jti:${kioskJti}`,
        identifier: `kiosk-jti:${employee.id}`,
        value: "active",
        expiresAt: new Date(Date.now() + 300_000),
      },
    });
    token = jwt.sign(
      {
        id: employee.id,
        username: "kiosk",
        role: "Kiosk_Employee",
        employeeId: employee.id,
        jti: kioskJti,
      },
      process.env.JWT_SECRET!,
      { expiresIn: "5m" },
    );
    for (const url of [
      "/api/corrections",
      "/api/corrections/stats",
      `/api/corrections/${own.id}/history`,
    ]) {
      expect((await http("GET", url)).status).toBe(403);
    }
    expect((await http("POST", "/api/corrections", correction())).status).toBe(403);
  });
  it("rejects without reason, then persists rejection and returns settled request idempotently", async () => {
    const request = await seedRequest();
    const bad = await http("PATCH", `/api/corrections/${request.id}/status`, {
      status: "rejected",
      resolvedBy: "display",
    });
    expect(bad.status).toBe(400);
    expect(
      (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status,
    ).toBe("pending");
    const result = await http("PATCH", `/api/corrections/${request.id}/status`, {
      status: "rejected",
      resolvedBy: "display",
      rejectionReason: "No evidence",
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      status: "rejected",
      resolvedBy: "absence-admin",
      rejectionReason: "No evidence",
    });
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: "correction-record" } }))
        .salida,
    ).toBeNull();
    vi.mocked(SocketService.emit).mockClear();
    const repeated = await http("PATCH", `/api/corrections/${request.id}/status`, {
      status: "approved",
      resolvedBy: "other",
    });
    expect(repeated.body.status).toBe("rejected");
    expect(SocketService.emit).not.toHaveBeenCalled();
    expect(
      await prismaDirect.auditLog.count({ where: { action: "CORRECTION_REQUEST_STATUS_UPDATED" } }),
    ).toBe(1);
    const history = await http("GET", `/api/corrections/${request.id}/history`);
    expect(history.body.data[0]).toMatchObject({
      actorUsername: "absence-admin",
      details: { newStatus: "rejected" },
    });
  });
  it("allows Supervisor to approve a correction and update the linked record", async () => {
    const request = await seedRequest();
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Supervisor" } });
    const result = await http("PATCH", `/api/corrections/${request.id}/status`, {
      status: "approved",
      resolvedBy: "display",
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("approved");
    expect(
      await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: "correction-record" } }),
    ).toMatchObject({ salida: request.requestedValue, phase: "Completado" });
  });
  it("approves concurrently with one patch/audit/event winner and heals complete anomaly", async () => {
    const request = await seedRequest();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        http("PATCH", `/api/corrections/${request.id}/status`, {
          status: "approved",
          resolvedBy: "display",
        }),
      ),
    );
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.body.status).toBe("approved");
    }
    const record = await prismaDirect.timeRecord.findUniqueOrThrow({
      where: { id: "correction-record" },
    });
    expect(record).toMatchObject({ salida: request.requestedValue, phase: "Completado" });
    expect(await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_EDITED" } })).toBe(1);
    expect(
      await prismaDirect.auditLog.count({ where: { action: "CORRECTION_REQUEST_STATUS_UPDATED" } }),
    ).toBe(1);
    expect(
      vi
        .mocked(SocketService.emit)
        .mock.calls.filter(([event]) => event === "correctionRequest:updated"),
    ).toHaveLength(1);
    expect(
      vi.mocked(SocketService.emit).mock.calls.filter(([event]) => event === "timeRecord:updated"),
    ).toHaveLength(1);
    const audit = await prismaDirect.auditLog.findFirstOrThrow({
      where: { action: "CORRECTION_REQUEST_STATUS_UPDATED" },
    });
    expect(audit).toMatchObject({
      actorUsername: "absence-admin",
      metadata: { actorRole: "Super_Administrador" },
    });
  });
  it("rolls back pending claim when the approved record write fails", async () => {
    const request = await seedRequest();
    await prismaDirect.$executeRaw`CREATE FUNCTION test_correction_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'spec016 record write failed'; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_correction_fail BEFORE UPDATE ON time_records FOR EACH ROW EXECUTE FUNCTION test_correction_fail()`;
    try {
      const response = await http("PATCH", `/api/corrections/${request.id}/status`, {
        status: "approved",
        resolvedBy: "actor",
      });
      expect(response.status).toBe(500);
      expect(
        (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
          .status,
      ).toBe("pending");
      expect(
        (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: "correction-record" } }))
          .salida,
      ).toBeNull();
      expect(SocketService.emit).not.toHaveBeenCalled();
      expect(await prismaDirect.auditLog.count({ where: { action: "TIME_RECORD_EDITED" } })).toBe(
        0,
      );
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_correction_fail ON time_records`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_correction_fail()`;
    }
  });
  it("returns 404 for absent resolution and rolls back invalid correction field", async () => {
    expect(
      (
        await http("PATCH", "/api/corrections/missing/status", {
          status: "approved",
          resolvedBy: "actor",
        })
      ).status,
    ).toBe(404);
    const request = await seedRequest({ recordField: "employeeName" });
    expect(
      (
        await http("PATCH", `/api/corrections/${request.id}/status`, {
          status: "approved",
          resolvedBy: "actor",
        })
      ).status,
    ).toBe(400);
    expect(
      (await prismaDirect.correctionRequest.findUniqueOrThrow({ where: { id: request.id } }))
        .status,
    ).toBe("pending");
  });
  it("includes correction tombstones for delta and resolved fallback timeline", async () => {
    const request = await seedRequest({
      status: "approved",
      resolvedAt: new Date(),
      resolvedBy: "display",
      isDeleted: true,
    });
    expect((await http("GET", "/api/corrections")).body.total).toBe(0);
    const delta = await http("GET", "/api/corrections?since=1");
    expect(delta.body.requests[0]).toMatchObject({ id: request.id, isDeleted: true });
    const history = await http("GET", `/api/corrections/${request.id}/history`);
    expect(history.body.data).toHaveLength(2);
    expect(history.body.data[1]).toMatchObject({
      actorUsername: "display",
      details: { source: "fallback", newStatus: "approved" },
    });
  });
  it.each(routes)(
    "enforces authentication and persisted roles for %s %s",
    async (method, url, protectedRole) => {
      const body = method === "POST" || method === "PATCH" ? {} : undefined;
      expect((await http(method, url, body, null)).status).toBe(401);
      if (protectedRole) {
        await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
        expect((await http(method, url, body)).status).toBe(403);
        expect(await prismaDirect.leaveRecord.count()).toBe(0);
        expect(await prismaDirect.correctionRequest.count()).toBe(0);
        expect(SocketService.emit).not.toHaveBeenCalled();
      }
    },
  );
});
