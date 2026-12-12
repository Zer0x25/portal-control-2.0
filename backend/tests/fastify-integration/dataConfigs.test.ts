import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { PDFDocument } from "pdf-lib";
import fs from "node:fs/promises";
import path from "node:path";
import { createFastifyRuntime } from "../../src/fastify/runtime";
import { prismaDirect } from "../../src/services/db";
import { AuthService } from "../../src/services/AuthService";
import { SocketService } from "../../src/services/socketService";
import { companyPolicyStorage } from "../../src/services/companyPolicyStorage";
import { ConfigService } from "../../src/services/ConfigService";
import { configFlows } from "../../src/services/configFlows";
import { closureValidationService } from "../../src/services/closureValidationService";
import { phase2Service } from "../../src/services/seeder/Phase2Service";
import { addBusinessDaysChile, getMonthEndBusinessDateChile } from "../../src/utils/timeUtils";
import { assertConnectedToTestDb, resetIntegrationDb } from "../integration/_support/testDb";
import { httpClient } from "./_support/http";
let fastify: FastifyInstance, token: string, actorId: string;
const emit = vi.spyOn(SocketService, "emit");
const owned = new Set<string>();
const directory = path.resolve(process.cwd(), "uploads", "company-policy");
const brandDirectory = path.resolve(process.cwd(), "uploads", "brand-logo");
const ownedLogo = new Set<string>();
const originalUpload = configFlows.upload;
vi.spyOn(configFlows, "upload").mockImplementation((file, actor) => {
  if (file) owned.add(file.filename);
  return originalUpload(file, actor);
});
const originalStore = companyPolicyStorage.store;
vi.spyOn(companyPolicyStorage, "store").mockImplementation(async (...args) => {
  const file = await originalStore(...args);
  owned.add(file.filename);
  return file;
});
const reading = { meterConfigId: "water", authorUsername: "client-author", value: 12.5 };
const note = { content: "Reminder", authorUsername: "client-author" };
const routes = [
  ["GET", "/api/meters"],
  ["POST", "/api/meters/bulk"],
  ["GET", "/api/notes"],
  ["POST", "/api/notes"],
  ["PUT", "/api/notes/missing"],
  ["DELETE", "/api/notes/missing"],
  ["GET", "/api/configs/server-time"],
  ["GET", "/api/configs"],
  ["GET", "/api/configs/missing"],
  ["GET", "/api/configs/validate-closure?date=2020-01-01"],
  ["POST", "/api/configs/custom"],
  ["POST", "/api/configs/company-policy"],
  ["POST", "/api/configs/brand-logo"],
] as const;
async function cleanup() {
  for (const filename of owned)
    await fs.unlink(path.join(directory, path.basename(filename))).catch(() => undefined);
  owned.clear();
  for (const filename of ownedLogo)
    await fs.unlink(path.join(brandDirectory, path.basename(filename))).catch(() => undefined);
  ownedLogo.clear();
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
  await cleanup();
  await resetIntegrationDb();
  emit.mockClear();
  const actor = await prismaDirect.user.create({
    data: { username: "data-admin", role: "Super_Administrador", passwordHash: "test-only" },
  });
  actorId = actor.id;
  token = (
    await AuthService.createSession(actor.id, actor.username, actor.role, undefined, "spec020")
  ).token;
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await cleanup();
  await resetIntegrationDb();
  await fastify.close();
  vi.restoreAllMocks();
});
describe("Spec020 data/configs on Fastify", () => {
  const http = httpClient(
    () => fastify,
    () => token,
  );
  async function upload(
    bytes: Buffer,
    name = "Policy.pdf",
    mime = "application/pdf",
    field = "file",
    access: string | null = token,
  ) {
    const boundary = "spec020-boundary";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await fastify.inject({
      method: "POST",
      url: "/api/configs/company-policy",
      headers: {
        "content-type": `multipart/form-data; boundary=${boundary}`,
        ...(access ? { authorization: `Bearer ${access}` } : {}),
      },
      payload,
    });
    return { status: res.statusCode, body: res.json() };
  }
  it("creates whole meter batch, strips ignored input fields and emits one count", async () => {
    const res = await http("POST", "/api/meters/bulk", [
      { ...reading, id: "client-id", timestamp: "2000-01-01T00:00:00Z", extra: "ignored" },
      { ...reading, authorUsername: "another-spoof", value: 0, isRecharge: true, notes: "" },
    ]);
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({
      meterConfigId: "water",
      authorUsername: "data-admin",
      value: 12.5,
      syncStatus: "synced",
      isDeleted: false,
      isRecharge: false,
    });
    expect(res.body.data[0].id).not.toBe("client-id");
    expect(res.body.data[0].timestamp).not.toContain("2000-01-01");
    expect(res.body.data[1].notes).toBeNull();
    expect(
      res.body.data.every((row: { authorUsername: string }) => row.authorUsername === "data-admin"),
    ).toBe(true);
    const audits = await prismaDirect.auditLog.findMany({
      where: { action: "METERREADING_CREATE" },
    });
    expect(audits).toHaveLength(2);
    expect(audits.every((audit) => audit.actorUsername === "data-admin")).toBe(true);
    expect(audits.map((audit) => (audit.details as { id: string }).id).sort()).toEqual(
      res.body.data.map((row: { id: string }) => row.id).sort(),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith("meter:updated", { count: 2 });
  });
  it("rolls back all meter readings when an insertion in the batch fails", async () => {
    await prismaDirect.$executeRaw`CREATE FUNCTION test_meter_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.value = 13 THEN RAISE EXCEPTION 'test meter failure'; END IF; RETURN NEW; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_meter_fail BEFORE INSERT ON meter_readings FOR EACH ROW EXECUTE FUNCTION test_meter_fail()`;
    try {
      const result = await http("POST", "/api/meters/bulk", [
        { ...reading, value: 1 },
        { ...reading, value: 13 },
        { ...reading, value: 2 },
      ]);
      expect(result.status).toBe(500);
      expect(await prismaDirect.meterReading.count()).toBe(0);
      expect(await prismaDirect.auditLog.count({ where: { action: "METERREADING_CREATE" } })).toBe(
        0,
      );
      expect(emit).not.toHaveBeenCalled();
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_meter_fail ON meter_readings`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_meter_fail()`;
    }
  });
  it("rolls back the meter batch when its audit fails", async () => {
    await prismaDirect.$executeRaw`CREATE FUNCTION test_meter_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'METERREADING_CREATE' THEN RAISE EXCEPTION 'test meter audit failure'; END IF; RETURN NEW; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_meter_audit_fail BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_meter_audit_fail()`;
    try {
      const result = await http("POST", "/api/meters/bulk", [reading, { ...reading, value: 1 }]);
      expect(result.status).toBe(500);
      expect(await prismaDirect.meterReading.count()).toBe(0);
      expect(await prismaDirect.auditLog.count({ where: { action: "METERREADING_CREATE" } })).toBe(
        0,
      );
      expect(emit).not.toHaveBeenCalled();
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_meter_audit_fail ON audit_logs`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_meter_audit_fail()`;
    }
  });
  it("rejects invalid 51st reading before all writes; empty batch remains accepted", async () => {
    expect(
      (
        await http("POST", "/api/meters/bulk", [
          ...Array.from({ length: 50 }, () => reading),
          { ...reading, value: "invalid" },
        ])
      ).status,
    ).toBe(400);
    expect(await prismaDirect.meterReading.count()).toBe(0);
    expect(emit).not.toHaveBeenCalled();
    expect((await http("POST", "/api/meters/bulk", [])).body).toEqual({ success: true, data: [] });
    expect(emit).toHaveBeenCalledExactlyOnceWith("meter:updated", { count: 0 });
  });
  it("filters/deltas/paginates meters with effective month selection", async () => {
    await prismaDirect.meterReading.createMany({
      data: [
        { ...reading, timestamp: new Date("2026-01-01T12:00:00Z") },
        { ...reading, meterConfigId: "gas", timestamp: new Date("2026-01-02T12:00:00Z") },
      ],
    });
    const full = await http("GET", "/api/meters");
    expect(full.body.data).toHaveLength(2);
    expect(full.body).not.toHaveProperty("pagination");
    const page = await http("GET", "/api/meters?page=1&pageSize=1");
    expect(page.body.pagination).toEqual({ total: 2, page: 1, totalPages: 2 });
    expect(page.body.data[0].meterConfigId).toBe("gas");
    expect((await http("GET", "/api/meters?meterId=water")).body.data).toHaveLength(1);
    expect(
      (await http("GET", `/api/meters?since=${new Date("2026-01-02T00:00:00Z").getTime()}`)).body
        .data,
    ).toHaveLength(1);
    expect(
      (await http("GET", "/api/meters?startDate=2026-01-01&endDate=2026-01-03")).body.data,
    ).toHaveLength(2);
    expect((await http("GET", "/api/meters?month=2020-01")).body.data).toHaveLength(0);
    expect((await http("GET", "/api/meters?month=2026-01")).body.data).toHaveLength(2);
    expect((await http("GET", "/api/meters?page=invalid&pageSize=1")).status).toBe(400);
  });
  it.each([
    { timezone: "UTC", offset: 0, included: true },
    { timezone: "America/Santiago", offset: 180, included: true },
  ])(
    "uses Chile meter date bounds regardless of host in $timezone",
    async ({ timezone, offset, included }) => {
      vi.stubEnv("TZ", timezone);
      expect(new Date("2026-01-02T00:00:00Z").getTimezoneOffset()).toBe(offset);
      const meter = await prismaDirect.meterReading.create({
        data: { ...reading, timestamp: new Date("2026-01-02T12:00:00Z") },
      });
      const res = await http("GET", "/api/meters?startDate=2026-01-02&endDate=2026-01-02");
      expect(res.status).toBe(200);
      // Both hosts select the same Chile calendar day.
      expect(res.body.data.map((row: { id: string }) => row.id)).toEqual(
        included ? [meter.id] : [],
      );
    },
  );
  it("keeps page ordering stable when timestamps tie", async () => {
    const timestamp = new Date("2026-01-01T12:00:00Z");
    await prismaDirect.meterReading.createMany({
      data: [
        { ...reading, id: "meter-a", timestamp },
        { ...reading, id: "meter-z", timestamp },
      ],
    });
    const first = await http("GET", "/api/meters?page=1&pageSize=1");
    const second = await http("GET", "/api/meters?page=2&pageSize=1");
    expect(first.body.data[0].id).toBe("meter-z");
    expect(second.body.data[0].id).toBe("meter-a");
  });
  it.each([
    "page=0&pageSize=1",
    "page=1&pageSize=0",
    "page=1&pageSize=501",
    "page=1",
    "pageSize=1",
    "page=1.5&pageSize=1",
    "since=NaN",
    "since=-1",
    "since=8640000000000001",
    "meterId=water&meterId=gas",
    "startDate=2026-02-30",
    "month=2026-13",
    "startDate=2026-02-02&endDate=2026-02-01",
    "month=2026-01&startDate=2026-01-01",
  ])("rejects invalid meter query %s with 400", async (query) => {
    expect((await http("GET", `/api/meters?${query}`)).status).toBe(400);
  });
  it.each(["NaN", "-1", "8640000000000001", "1.5"])(
    "rejects invalid note delta %s",
    async (since) => {
      expect((await http("GET", `/api/notes?since=${since}`)).status).toBe(400);
    },
  );
  it.each(["2026-01-02", "2026-09-06"])(
    "uses exact Chile day boundaries including DST for %s",
    async (date) => {
      // September 6 has no local midnight: its first valid instant is 01:00 (-03).
      const start = date === "2026-09-06" ? "2026-09-06T04:00:00Z" : "2026-01-02T03:00:00Z";
      const end = date === "2026-09-06" ? "2026-09-07T03:00:00Z" : "2026-01-03T03:00:00Z";
      const base = new Date(start).getTime(),
        upper = new Date(end).getTime();
      await prismaDirect.meterReading.createMany({
        data: [base - 1, base, upper - 1, upper].map((ms, index) => ({
          ...reading,
          value: index,
          timestamp: new Date(ms),
        })),
      });
      const response = await http("GET", `/api/meters?startDate=${date}&endDate=${date}`);
      expect(response.status).toBe(200);
      expect(response.body.data.map((row: { value: number }) => row.value)).toEqual([2, 1]);
      const delta = await http(
        "GET",
        `/api/meters?startDate=${date}&endDate=${date}&since=${upper - 1}`,
      );
      expect(delta.body.data.map((row: { value: number }) => row.value)).toEqual([2]);
    },
  );
  it.each(["CREATE", "UPDATE", "DELETE"])(
    "rolls back note %s and emits no event if its audit fails",
    async (operation) => {
      const existing =
        operation === "CREATE" ? null : await prismaDirect.quickNote.create({ data: note });
      await prismaDirect.$executeRaw`CREATE FUNCTION test_note_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action LIKE 'QUICKNOTE_%' THEN RAISE EXCEPTION 'test note audit failure'; END IF; RETURN NEW; END; $$`;
      await prismaDirect.$executeRaw`CREATE TRIGGER test_note_audit_fail BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION test_note_audit_fail()`;
      try {
        const response =
          operation === "CREATE"
            ? await http("POST", "/api/notes", note)
            : await http(operation === "UPDATE" ? "PUT" : "DELETE", `/api/notes/${existing!.id}`);
        expect(response.status).toBe(500);
        expect(await prismaDirect.quickNote.count()).toBe(existing ? 1 : 0);
        if (existing)
          expect(
            (await prismaDirect.quickNote.findUniqueOrThrow({ where: { id: existing.id } }))
              .isArchived,
          ).toBe(false);
        expect(
          await prismaDirect.auditLog.count({ where: { action: { startsWith: "QUICKNOTE_" } } }),
        ).toBe(0);
        expect(emit).not.toHaveBeenCalled();
      } finally {
        await prismaDirect.$executeRaw`DROP TRIGGER test_note_audit_fail ON audit_logs`;
        await prismaDirect.$executeRaw`DROP FUNCTION test_note_audit_fail()`;
      }
    },
  );
  it("creates note with session author/defaults and archives/deletes with existing event shapes", async () => {
    const res = await http("POST", "/api/notes", {
      ...note,
      id: "client",
      isArchived: true,
      color: "",
      extra: "ignored",
    });
    expect(res.status).toBe(201);
    const n = res.body.data;
    expect(n).toMatchObject({
      authorUsername: "data-admin",
      isArchived: false,
      color: "amber",
      reminderEnabled: true,
      syncStatus: "synced",
      isDeleted: false,
    });
    expect(emit).toHaveBeenCalledWith("quickNote:created", expect.objectContaining({ id: n.id }));
    expect((await http("GET", "/api/notes")).body.data).toHaveLength(1);
    const archived = await http("PUT", `/api/notes/${n.id}`);
    expect(archived.body.data.isArchived).toBe(true);
    expect(archived.body.data).not.toHaveProperty("syncStatus");
    expect(emit).toHaveBeenCalledWith(
      "quickNote:updated",
      expect.objectContaining({ id: n.id, syncStatus: "synced" }),
    );
    expect((await http("GET", "/api/notes")).body.data[0].isArchived).toBe(true);
    expect((await http("DELETE", `/api/notes/${n.id}`)).body).toEqual({
      success: true,
      message: "Nota eliminada",
    });
    expect(emit).toHaveBeenCalledWith("quickNote:deleted", { id: n.id });
    expect(await prismaDirect.quickNote.count()).toBe(0);
    const audits = await prismaDirect.auditLog.findMany({
      where: { action: { startsWith: "QUICKNOTE_" } },
    });
    expect(audits).toHaveLength(3);
    expect(audits.every((audit) => audit.actorUsername === "data-admin")).toBe(true);
    expect(audits.map((audit) => audit.action).sort()).toEqual([
      "QUICKNOTE_CREATE",
      "QUICKNOTE_DELETE",
      "QUICKNOTE_UPDATE",
    ]);
  });
  it("validates note content and handles missing IDs and delta", async () => {
    expect((await http("POST", "/api/notes", { ...note, content: "" })).status).toBe(400);
    expect(await prismaDirect.quickNote.count()).toBe(0);
    expect(emit).not.toHaveBeenCalled();
    for (const method of ["PUT", "DELETE"] as const)
      expect((await http(method, "/api/notes/missing")).status).toBe(404);
    await prismaDirect.quickNote.create({ data: { ...note, updatedAt: new Date("2020-01-01") } });
    expect((await http("GET", "/api/notes?since=1")).body.data).toHaveLength(1);
    expect((await http("GET", `/api/notes?since=${Date.now() + 100000}`)).body.data).toEqual([]);
  });
  it("config read protects two keys by persisted role and preserves nullable/scalar values", async () => {
    await prismaDirect.systemConfig.createMany({
      data: [
        { key: "SMTP_CONFIG", value: '{"profiles":[]}' },
        { key: "EMAIL_NOTIFICATION_RULES", value: '{"enabled":true}' },
        { key: "ordinary", value: '"text"' },
      ],
    });
    expect((await http("GET", "/api/configs")).body).toHaveLength(3);
    expect((await http("GET", "/api/configs/missing")).body).toBeNull();
    expect((await http("GET", "/api/configs/ordinary")).body).toBe("text");
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    expect((await http("GET", "/api/configs")).body).toEqual([{ key: "ordinary", value: "text" }]);
    for (const key of ["SMTP_CONFIG", "EMAIL_NOTIFICATION_RULES"])
      expect((await http("GET", `/api/configs/${key}`)).status).toBe(403);
    expect((await http("GET", "/api/configs/ordinary")).status).toBe(200);
    const time = (await http("GET", "/api/configs/server-time")).body;
    expect(time.timezone).toBe("America/Santiago");
    expect(new Date(time.iso).getTime()).toBe(time.timestamp);
  });
  it("rejects direct POST /api/configs/:key writes to protected email keys", async () => {
    const smtpRes = await http("POST", "/api/configs/SMTP_CONFIG", { value: { profiles: [] } });
    expect(smtpRes.status).toBe(403);
    expect(String(smtpRes.body.message)).toContain("/api/email/config");

    const rulesRes = await http("POST", "/api/configs/EMAIL_NOTIFICATION_RULES", { value: {} });
    expect(rulesRes.status).toBe(403);
    expect(String(rulesRes.body.message)).toContain("/api/email/rules");
  });
  it("stores SMTP credentials via ConfigService but redacts old and new values from persisted audits", async () => {
    await prismaDirect.systemConfig.create({
      data: { key: "SMTP_CONFIG", value: JSON.stringify({ password: "old-smtp-fixture" }) },
    });
    const value = { profiles: [{ auth: { pass: "new-smtp-fixture" } }] };
    await ConfigService.set("SMTP_CONFIG", value, "data-admin");
    const stored = await prismaDirect.systemConfig.findUniqueOrThrow({
      where: { key: "SMTP_CONFIG" },
    });
    expect(JSON.parse(stored.value)).toEqual(value);
    const audits = await prismaDirect.auditLog.findMany({ where: { action: "CONFIG_SET" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.details).toMatchObject({
      key: "SMTP_CONFIG",
      previousValue: "[REDACTED]",
      newValue: "[REDACTED]",
    });
    expect(JSON.stringify(audits)).not.toMatch(/old-smtp-fixture|new-smtp-fixture/);
  });
  it("masks generic SMTP get/list and retains secret when ConfigService merges a masked profile", async () => {
    const value = {
      profiles: [
        { host: "smtp.invalid", user: "owner", port: 587, secure: false, pass: "smtp-fixture" },
      ],
    };
    await prismaDirect.systemConfig.create({
      data: { key: "SMTP_CONFIG", value: JSON.stringify(value) },
    });
    const read = await http("GET", "/api/configs/SMTP_CONFIG");
    expect(read.body.profiles[0].pass).toBe("********");
    expect(JSON.stringify((await http("GET", "/api/configs")).body)).not.toContain("smtp-fixture");
    const saved = await ConfigService.set("SMTP_CONFIG", read.body, "data-admin");
    expect(saved).toEqual(value);
    expect(JSON.stringify((await http("GET", "/api/configs/SMTP_CONFIG")).body)).not.toContain(
      "smtp-fixture",
    );
    expect(
      JSON.parse(
        (await prismaDirect.systemConfig.findUniqueOrThrow({ where: { key: "SMTP_CONFIG" } }))
          .value,
      ),
    ).toEqual(value);
    read.body.profiles[0].host = "different.invalid";
    await expect(ConfigService.set("SMTP_CONFIG", read.body, "data-admin")).rejects.toMatchObject({
      statusCode: 400,
    });
  });
  it("writes config JSON with one audit and event; supervisor elevated cannot write", async () => {
    const res = await http("POST", "/api/configs/custom", {
      value: { enabled: true },
      actorUsername: "spoof",
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: true });
    expect(
      (await prismaDirect.systemConfig.findUniqueOrThrow({ where: { key: "custom" } })).value,
    ).toBe('{"enabled":true}');
    const audits = await prismaDirect.auditLog.findMany({ where: { action: "CONFIG_SET" } });
    expect(audits).toHaveLength(1);
    expect(audits[0].actorUsername).toBe("data-admin");
    expect(emit).toHaveBeenCalledExactlyOnceWith("config:updated", {
      key: "custom",
      value: { enabled: true },
    });
    await prismaDirect.user.update({
      where: { id: actorId },
      data: { role: "Administrador" },
    });
    expect((await http("POST", "/api/configs/custom", { value: false })).status).toBe(403);
    expect((await http("GET", "/api/configs/validate-closure?date=2020-01-01")).status).toBe(403);
  });
  it("blocks closure from actual anomalies without changing lock/audit/events", async () => {
    await prismaDirect.employee.create({
      data: {
        id: "closure-emp",
        name: "Employee",
        rut: "12345678-9",
        position: "Operator",
        area: "Ops",
        workdayType: "Ordinaria",
      },
    });
    await prismaDirect.timeRecord.create({
      data: {
        employeeId: "closure-emp",
        employeeName: "Employee",
        date: "2020-01-01",
        phase: "AnomaliaManual",
      },
    });
    const validation = await http("GET", "/api/configs/validate-closure?date=2020-01-01");
    expect(validation.status).toBe(200);
    expect(validation.body.allowed).toBe(false);
    expect(validation.body.details.total).toBe(1);
    const res = await http("POST", "/api/configs/accounting_lock_date", { value: "2020-01-01" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("LOCK_DATE_BLOCKED");
    expect(res.body).not.toHaveProperty("details");
    expect(await prismaDirect.systemConfig.count()).toBe(0);
    expect(await prismaDirect.auditLog.count({ where: { action: "CONFIG_SET" } })).toBe(0);
    expect(emit).not.toHaveBeenCalled();
    expect((await http("GET", "/api/configs/validate-closure")).status).toBe(400);
    expect((await http("GET", "/api/configs/validate-closure?date=not-a-date")).status).toBe(400);
  });
  it("closes valid period, preserves future-date 500 and fallback lock", async () => {
    expect((await http("GET", "/api/configs/accounting_lock_date")).body).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    expect(
      (await http("POST", "/api/configs/accounting_lock_date", { value: "2020-01-01" })).status,
    ).toBe(200);
    expect(
      (await http("POST", "/api/configs/accounting_lock_date", { value: "2999-01-01" })).status,
    ).toBe(500);
    expect(
      (
        await prismaDirect.systemConfig.findUniqueOrThrow({
          where: { key: "accounting_lock_date" },
        })
      ).value,
    ).toBe('"2020-01-01"');
  });
  it.each(["manual", "automatic"])(
    "keeps the %s closure transaction alive during validation longer than five seconds",
    async (kind) => {
      const validate =
        closureValidationService.validateManualClosure.bind(closureValidationService);
      const delayedValidation = vi
        .spyOn(closureValidationService, "validateManualClosure")
        .mockImplementation(async (date) => {
          await new Promise((resolve) => setTimeout(resolve, 5_200));
          return validate(date);
        });
      try {
        if (kind === "manual") {
          expect(
            (await http("POST", "/api/configs/accounting_lock_date", { value: "2020-01-01" }))
              .status,
          ).toBe(200);
        } else {
          expect(
            await closureValidationService.triggerAccountingAutoClosureNow("data-admin"),
          ).toMatchObject({ applied: true });
        }
        expect(delayedValidation).toHaveBeenCalledOnce();
        expect(
          await prismaDirect.systemConfig.count({ where: { key: "accounting_lock_date" } }),
        ).toBe(1);
        expect(
          await prismaDirect.auditLog.count({
            where: {
              action: kind === "manual" ? "CONFIG_SET" : "CIERRE_CONTABLE_AUTOMATICO_APLICADO",
            },
          }),
        ).toBe(1);
      } finally {
        delayedValidation.mockRestore();
      }
    },
    20_000,
  );
  it("expires pending corrections inside the automatic closure period (spec 149)", async () => {
    const now = new Date();
    let targetMonth = now.getMonth() + 1 - 2;
    let targetYear = now.getFullYear();
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }
    const candidate = getMonthEndBusinessDateChile(targetYear, targetMonth);
    // Ventana incremental corta para que validateManualClosure no escanee desde 2000.
    await prismaDirect.systemConfig.create({
      data: {
        key: "accounting_lock_date",
        value: JSON.stringify(addBusinessDaysChile(candidate, -40)),
      },
    });
    async function seedPendingCorrection(suffix: string, date: string) {
      await prismaDirect.employee.create({
        data: {
          id: `ac149-${suffix}-emp`,
          name: `Employee ${suffix}`,
          rut: `ac149-${suffix}-rut`,
          position: "Operator",
          area: "Ops",
          workdayType: "Ordinaria",
        },
      });
      const record = await prismaDirect.timeRecord.create({
        data: {
          id: `ac149-${suffix}-record`,
          employeeId: `ac149-${suffix}-emp`,
          employeeName: `Employee ${suffix}`,
          date,
          entrada: `${date}T08:00:00.000Z`,
        },
      });
      const request = await prismaDirect.correctionRequest.create({
        data: {
          id: `ac149-${suffix}-request`,
          employeeId: record.employeeId,
          timeRecordId: record.id,
          recordField: "entrada",
          originalValue: `${date}T08:00:00.000Z`,
          requestedValue: `${date}T07:55:00.000Z`,
          reason: "Marcaje olvidado",
        },
      });
      return { record, request };
    }
    const inside = await seedPendingCorrection("in", candidate);
    const outside = await seedPendingCorrection("out", addBusinessDaysChile(candidate, 1));

    const res = await http("POST", "/api/admin/trigger-accounting-autoclose", {});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ applied: true, expiredPendingCorrections: 1 });

    const expired = await prismaDirect.correctionRequest.findUniqueOrThrow({
      where: { id: inside.request.id },
    });
    expect(expired.status).toBe("rejected");
    expect(expired.resolvedBy).toBe("data-admin");
    expect(expired.resolvedAt).not.toBeNull();
    expect(expired.rejectionReason).toContain("cerrado contablemente");
    expect(
      (await prismaDirect.timeRecord.findUniqueOrThrow({ where: { id: inside.record.id } }))
        .entrada,
    ).toBe(`${candidate}T08:00:00.000Z`);

    const stillPending = await prismaDirect.correctionRequest.findUniqueOrThrow({
      where: { id: outside.request.id },
    });
    expect(stillPending.status).toBe("pending");
    expect(stillPending.resolvedAt).toBeNull();

    const audits = await prismaDirect.auditLog.findMany({
      where: { action: "CORRECTION_REQUEST_STATUS_UPDATED" },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].actorUsername).toBe("data-admin");
    expect(audits[0].details).toMatchObject({
      requestId: inside.request.id,
      newStatus: "rejected",
      previousStatus: "pending",
    });

    const summary = await prismaDirect.auditLog.findFirst({
      where: {
        action: {
          in: ["CIERRE_CONTABLE_AUTOMATICO_APLICADO", "CIERRE_CONTABLE_AUTOMATICO_CON_ANOMALIAS"],
        },
      },
    });
    expect(summary).not.toBeNull();
    expect(JSON.stringify(summary?.metadata)).toContain("expiredPendingCorrections");

    expect(emit).toHaveBeenCalledWith(
      "correctionRequest:updated",
      expect.objectContaining({ id: inside.request.id, status: "rejected" }),
    );
  });
  it("re-triggering the automatic closure heals pending corrections in an already closed period (spec 149)", async () => {
    const now = new Date();
    let targetMonth = now.getMonth() + 1 - 2;
    let targetYear = now.getFullYear();
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }
    const candidate = getMonthEndBusinessDateChile(targetYear, targetMonth);
    await prismaDirect.systemConfig.create({
      data: { key: "accounting_lock_date", value: JSON.stringify(candidate) },
    });
    await prismaDirect.employee.create({
      data: {
        id: "ac149-heal-emp",
        name: "Employee heal",
        rut: "ac149-heal-rut",
        position: "Operator",
        area: "Ops",
        workdayType: "Ordinaria",
      },
    });
    const record = await prismaDirect.timeRecord.create({
      data: {
        id: "ac149-heal-record",
        employeeId: "ac149-heal-emp",
        employeeName: "Employee heal",
        date: candidate,
        entrada: `${candidate}T08:00:00.000Z`,
      },
    });
    const request = await prismaDirect.correctionRequest.create({
      data: {
        id: "ac149-heal-request",
        employeeId: record.employeeId,
        timeRecordId: record.id,
        recordField: "entrada",
        originalValue: `${candidate}T08:00:00.000Z`,
        requestedValue: `${candidate}T07:55:00.000Z`,
        reason: "Marcaje olvidado",
      },
    });

    const res = await http("POST", "/api/admin/trigger-accounting-autoclose", {});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ applied: false, expiredPendingCorrections: 1 });

    const healed = await prismaDirect.correctionRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(healed.status).toBe("rejected");
    expect(healed.rejectionReason).toContain("cerrado contablemente");
  });
  it("seeder skips rolling-locked records and the post-seed sweep expires zombies (spec 149)", async () => {
    const now = new Date();
    let targetMonth = now.getMonth() + 1 - 2;
    let targetYear = now.getFullYear();
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }
    // El candidato del cierre automático coincide con el último día bloqueado
    // por el lock rolling (date < día 1 del mes anterior).
    const candidate = getMonthEndBusinessDateChile(targetYear, targetMonth);
    const openDate = addBusinessDaysChile(candidate, 1);
    await prismaDirect.systemConfig.create({
      data: {
        key: "accounting_lock_date",
        value: JSON.stringify(addBusinessDaysChile(candidate, -40)),
      },
    });
    await prismaDirect.employee.create({
      data: {
        id: "ac149-seed-emp",
        name: "Employee seed",
        rut: "ac149-seed-rut",
        position: "Operator",
        area: "Ops",
        workdayType: "Ordinaria",
      },
    });
    async function seedRecord(suffix: string, date: string) {
      return prismaDirect.timeRecord.create({
        data: {
          id: `ac149-seed-${suffix}-record`,
          employeeId: "ac149-seed-emp",
          employeeName: "Employee seed",
          date,
          phase: "Completado",
          entrada: `${date}T08:00:00.000Z`,
          salida: `${date}T17:00:00.000Z`,
        },
      });
    }
    const lockedRecord = await seedRecord("locked", candidate);
    const openRecord = await seedRecord("open", openDate);
    // Zombie preexistente en el período bloqueado (de una siembra anterior).
    const zombie = await prismaDirect.correctionRequest.create({
      data: {
        id: "ac149-seed-zombie",
        employeeId: "ac149-seed-emp",
        timeRecordId: lockedRecord.id,
        recordField: "entrada",
        originalValue: `${candidate}T08:00:00.000Z`,
        requestedValue: `${candidate}T07:55:00.000Z`,
        reason: "Ajuste por validacion de reloj en terreno.",
      },
    });

    await phase2Service.seedCorrectionRequests(
      90,
      1,
      () => {},
      () => {},
    );

    const seeded = await prismaDirect.correctionRequest.findMany({
      where: { id: { not: zombie.id } },
    });
    expect(seeded).toHaveLength(1);
    expect(seeded[0].timeRecordId).toBe(openRecord.id);
    expect(seeded[0].status).toBe("pending");

    const sweep = await closureValidationService.expireLockedPendingCorrections("SEEDER");
    expect(sweep.expiredPendingCorrections).toBe(1);
    expect(sweep.cutoffDate >= candidate).toBe(true);

    const expiredZombie = await prismaDirect.correctionRequest.findUniqueOrThrow({
      where: { id: zombie.id },
    });
    expect(expiredZombie.status).toBe("rejected");
    expect(expiredZombie.resolvedBy).toBe("SEEDER");
    expect(expiredZombie.rejectionReason).toContain("cerrado contablemente");

    const stillPending = await prismaDirect.correctionRequest.findUniqueOrThrow({
      where: { id: seeded[0].id },
    });
    expect(stillPending.status).toBe("pending");
  });
  it("returns the effective accounting cutoff and rejects backward lock moves (spec 150)", async () => {
    const now = new Date();
    let targetMonth = now.getMonth() + 1 - 2;
    let targetYear = now.getFullYear();
    if (targetMonth <= 0) {
      targetMonth += 12;
      targetYear -= 1;
    }
    const candidate = getMonthEndBusinessDateChile(targetYear, targetMonth);
    const stored = addBusinessDaysChile(candidate, -40);
    await prismaDirect.systemConfig.create({
      data: { key: "accounting_lock_date", value: JSON.stringify(stored) },
    });
    const effective = await http("GET", "/api/configs/accounting_lock_date");
    expect(effective.status).toBe(200);
    expect(effective.body).toBe(candidate);

    const backward = await http("POST", "/api/configs/accounting_lock_date", {
      value: addBusinessDaysChile(stored, -1),
    });
    expect(backward.status).toBe(400);
    expect(backward.body.code).toBe("LOCK_DATE_BACKWARD");
    const cleared = await http("POST", "/api/configs/accounting_lock_date", { value: null });
    expect(cleared.status).toBe(400);
    expect(cleared.body.code).toBe("LOCK_DATE_BACKWARD");
    expect(
      (
        await prismaDirect.systemConfig.findUniqueOrThrow({
          where: { key: "accounting_lock_date" },
        })
      ).value,
    ).toBe(JSON.stringify(stored));
    expect(await prismaDirect.auditLog.count({ where: { action: "CONFIG_SET" } })).toBe(0);
  });
  it("preserves nested secret redaction in generic config audits", async () => {
    const value = { nested: { password: "test-only-password", pin: "1234" }, visible: true };
    expect((await http("POST", "/api/configs/custom", { value })).status).toBe(200);
    const audit = await prismaDirect.auditLog.findFirstOrThrow({ where: { action: "CONFIG_SET" } });
    expect(audit.details).toMatchObject({
      newValue: { nested: { password: "[REDACTED]", pin: "[REDACTED]" }, visible: true },
    });
  });

  it("rolls back configuration and events if CONFIG_SET audit fails", async () => {
    await http("POST", "/api/configs/custom", { value: "before" });
    emit.mockClear();
    await prismaDirect.$executeRawUnsafe(`
      CREATE FUNCTION fail_config_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action = 'CONFIG_SET' THEN RAISE EXCEPTION 'test audit failure'; END IF;
      RETURN NEW; END $$;
    `);
    await prismaDirect.$executeRawUnsafe(`
      CREATE TRIGGER fail_config_audit BEFORE INSERT ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION fail_config_audit();
    `);
    try {
      expect((await http("POST", "/api/configs/custom", { value: "after" })).status).toBe(500);
      expect(
        (await prismaDirect.systemConfig.findUniqueOrThrow({ where: { key: "custom" } })).value,
      ).toBe(JSON.stringify("before"));
      expect(emit).not.toHaveBeenCalled();
    } finally {
      await prismaDirect.$executeRawUnsafe("DROP TRIGGER fail_config_audit ON audit_logs");
      await prismaDirect.$executeRawUnsafe("DROP FUNCTION fail_config_audit()");
    }
  });

  it.each([
    Buffer.from("pretend PDF"),
    Buffer.from("%PDF-1.4\nNot a document\n%%EOF"),
    Buffer.from("%PDF-1.4\ntruncated"),
  ])("rejects invalid PDF content and removes the staged file", async (bytes) => {
    const listFiles = () =>
      fs.readdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
    const before = await listFiles();
    expect((await upload(bytes)).status).toBe(400);
    expect(await listFiles()).toEqual(before);
    expect(await prismaDirect.systemConfig.count({ where: { key: "company_policy_meta" } })).toBe(
      0,
    );
  });

  it("removes the new PDF after persistence failure and keeps the previous download", async () => {
    const document = await PDFDocument.create();
    document.addPage();
    const bytes = Buffer.from(await document.save());
    const previous = await upload(bytes);
    const before = await fs.readdir(directory);
    const replace = vi.spyOn(configFlows, "upload");
    // Exercise actual file cleanup through the composed flow by failing its transaction.
    await prismaDirect.$executeRawUnsafe(`
      CREATE FUNCTION fail_policy_write() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.key = 'company_policy_meta' THEN RAISE EXCEPTION 'test persistence failure'; END IF;
      RETURN NEW; END $$;
    `);
    await prismaDirect.$executeRawUnsafe(`
      CREATE TRIGGER fail_policy_write BEFORE UPDATE ON system_configs
      FOR EACH ROW EXECUTE FUNCTION fail_policy_write();
    `);
    try {
      expect((await upload(bytes)).status).toBe(500);
      expect(await fs.readdir(directory)).toEqual(before);
      expect((await http("GET", "/api/configs/public/company-policy")).body.filename).toBe(
        previous.body.filename,
      );
      expect(replace).toHaveBeenCalled();
    } finally {
      await prismaDirect.$executeRawUnsafe("DROP TRIGGER fail_policy_write ON system_configs");
      await prismaDirect.$executeRawUnsafe("DROP FUNCTION fail_policy_write()");
    }
  });

  it("serializes concurrent PDF replacements and retains only the current file", async () => {
    const document = await PDFDocument.create();
    document.addPage();
    const bytes = Buffer.from(await document.save());
    const first = await upload(bytes);
    const results = await Promise.all([upload(bytes, "A.pdf"), upload(bytes, "B.pdf")]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    const current = (await http("GET", "/api/configs/public/company-policy")).body;
    const filenames = [first.body.filename, ...results.map((result) => result.body.filename)];
    for (const filename of filenames) {
      const exists = await fs.access(path.join(directory, filename)).then(
        () => true,
        () => false,
      );
      expect(exists).toBe(filename === current.filename);
    }
    const audits = await prismaDirect.auditLog.findMany({
      where: { action: "CONFIG_SET" },
    });
    const chain = audits.map(
      (audit) =>
        audit.details as {
          previousValue: { filename: string } | null;
          newValue: { filename: string };
        },
    );
    expect(chain.filter((entry) => entry.previousValue === null)).toHaveLength(1);
    expect(
      chain.filter((entry) => entry.previousValue?.filename === first.body.filename),
    ).toHaveLength(1);
    expect(chain.some((entry) => entry.newValue.filename === current.filename)).toBe(true);
  });

  it("public policy is anonymous, uploads PDF bytes, replaces file and preserves inline headers", async () => {
    // Sin reglamento: 200 + null (estado esperado, no error).
    const empty = await http("GET", "/api/configs/public/company-policy", undefined, null);
    expect(empty.status).toBe(200);
    expect(empty.body).toBeNull();
    expect(
      (await http("GET", "/api/configs/public/company-policy/file", undefined, null)).body,
    ).toEqual({ message: "No hay reglamento cargado" });
    const document = await PDFDocument.create();
    document.addPage();
    const bytes = Buffer.from(await document.save());
    const res = await upload(bytes, "Reglamento á.pdf");
    expect(res.status).toBe(201);
    expect(res.body.uploadedBy).toBe("data-admin");
    expect(res.body.size).toBe(bytes.length);
    owned.add(res.body.filename);
    const meta = await http("GET", "/api/configs/public/company-policy", undefined, null);
    expect(meta.status).toBe(200);
    expect(meta.body.filename).toBe(res.body.filename);
    const file = await http(
      "GET",
      "/api/configs/public/company-policy/file",
      undefined,
      null,
      true,
    );
    expect(file.status).toBe(200);
    expect(file.bytes).toEqual(bytes);
    expect(file.headers["content-type"]).toContain("application/pdf");
    expect(file.headers["content-disposition"]).toContain("inline; filename=");
    let partialStatus: number, partialBytes: Buffer, etag: string | undefined;

    const part = await fastify.inject({
      method: "GET",
      url: "/api/configs/public/company-policy/file",
      headers: { range: "bytes=0-3" },
    });
    partialStatus = part.statusCode;
    partialBytes = part.rawPayload;
    etag = part.headers.etag as string;
    expect(
      (
        await fastify.inject({
          method: "GET",
          url: "/api/configs/public/company-policy/file",
          headers: { "if-none-match": etag },
        })
      ).statusCode,
    ).toBe(304);

    expect(partialStatus).toBe(206);
    expect(partialBytes.toString()).toBe("%PDF");
    expect(etag).toBeTruthy();
    const next = await upload(bytes, "New.pdf");
    expect(next.status).toBe(201);
    owned.add(next.body.filename);
    await expect(fs.access(path.join(directory, res.body.filename))).rejects.toThrow();
    await fs.unlink(path.join(directory, next.body.filename));
    expect(
      (await http("GET", "/api/configs/public/company-policy/file", undefined, null)).status,
    ).toBe(404);
  });
  it("rejects missing/wrong MIME/unexpected file/oversize before metadata write", async () => {
    expect((await http("POST", "/api/configs/company-policy", {})).status).toBe(400);
    expect((await upload(Buffer.from("text"), "x.txt", "text/plain")).status).toBe(400);
    expect((await upload(Buffer.from("pdf"), "x.pdf", "application/pdf", "other")).status).toBe(
      400,
    );
    expect((await upload(Buffer.alloc(15 * 1024 * 1024 + 1), "huge.pdf")).status).toBe(413);
    expect(await prismaDirect.systemConfig.count()).toBe(0);
    expect(emit).not.toHaveBeenCalled();
  });
  it("uses basename for public policy path without traversing directories", async () => {
    const filename = `spec020-path-fastify.pdf`;
    owned.add(filename);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, filename), "owned-policy");
    await prismaDirect.systemConfig.create({
      data: {
        key: "company_policy_meta",
        value: JSON.stringify({ filename: `../../${filename}`, originalName: "Policy.pdf" }),
      },
    });
    const res = await http("GET", "/api/configs/public/company-policy/file", undefined, null, true);
    expect(res.status).toBe(200);
    expect(res.bytes.toString()).toBe("owned-policy");
  });
  it("keeps previous config and emits nothing on actual database write failure", async () => {
    await prismaDirect.systemConfig.create({ data: { key: "custom", value: "false" } });
    await prismaDirect.$executeRaw`CREATE FUNCTION test_config_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'spec020 write failed'; END; $$`;
    await prismaDirect.$executeRaw`CREATE TRIGGER test_config_fail BEFORE UPDATE ON system_configs FOR EACH ROW EXECUTE FUNCTION test_config_fail()`;
    try {
      expect((await http("POST", "/api/configs/custom", { value: true })).status).toBe(500);
      expect(
        (await prismaDirect.systemConfig.findUniqueOrThrow({ where: { key: "custom" } })).value,
      ).toBe("false");
      expect(emit).not.toHaveBeenCalled();
      expect(await prismaDirect.auditLog.count({ where: { action: "CONFIG_SET" } })).toBe(0);
    } finally {
      await prismaDirect.$executeRaw`DROP TRIGGER test_config_fail ON system_configs`;
      await prismaDirect.$executeRaw`DROP FUNCTION test_config_fail()`;
    }
  });
  it("allows Reloj_Control for meters/notes but retains admin-only mutations", async () => {
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Reloj_Control" } });
    expect((await http("POST", "/api/meters/bulk", [reading])).status).toBe(201);
    expect((await http("POST", "/api/notes", note)).status).toBe(201);
    expect((await http("POST", "/api/configs/custom", { value: 1 })).status).toBe(403);
  });
  it.each(routes)(
    "checks session before %s %s and persisted role for writes",
    async (method, url) => {
      const body = method === "POST" ? {} : undefined;
      expect((await http(method, url, body, null)).status).toBe(401);
      await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
      const readConfig =
        method === "GET" && url.startsWith("/api/configs") && !url.includes("validate-closure");
      expect((await http(method, url, body)).status).toBe(readConfig ? 200 : 403);
      expect(await prismaDirect.meterReading.count()).toBe(0);
      expect(await prismaDirect.quickNote.count()).toBe(0);
      expect(await prismaDirect.systemConfig.count()).toBe(0);
    },
  );
});

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

describe("Spec027 brand logo (branding_logo)", () => {
  const http = httpClient(
    () => fastify,
    () => token,
  );
  const brandDirectory = path.resolve(process.cwd(), "uploads", "brand-logo");

  async function uploadLogo(
    bytes: Buffer,
    name = "logo.png",
    mime = "image/png",
    field = "file",
    access: string | null = token,
  ) {
    const boundary = "spec027-boundary";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await fastify.inject({
      method: "POST",
      url: "/api/configs/brand-logo",
      headers: {
        "content-type": `multipart/form-data; boundary=${boundary}`,
        ...(access ? { authorization: `Bearer ${access}` } : {}),
      },
      payload,
    });
    return { status: res.statusCode, body: res.json(), bytes: res.rawPayload };
  }

  it("exposes the logo anonymously and rejects every non-image upload", async () => {
    // Lectura pública sin token: 200 + null cuando no hay configuración
    // (estado esperado, no error).
    const empty = await http("GET", "/api/configs/public/brand-logo", undefined, null);
    expect(empty.status).toBe(200);
    expect(empty.body).toBeNull();
    expect(
      (await http("GET", "/api/configs/public/brand-logo/file", undefined, null)).body,
    ).toEqual({ message: "No hay logo configurado" });

    // Subida sin token: 401.
    expect((await uploadLogo(Buffer.from("x"), "logo.png", "image/png", "file", null)).status).toBe(
      401,
    );
    // Rol sin permisos: 403.
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Usuario" } });
    expect((await uploadLogo(Buffer.from("x"))).status).toBe(403);
    await prismaDirect.user.update({
      where: { id: actorId },
      data: { role: "Super_Administrador" },
    });

    // MIME y contenido rechazados, sin dejar archivo nuevo.
    const before = await fs.readdir(brandDirectory).catch(() => [] as string[]);
    expect((await uploadLogo(Buffer.from("text"), "logo.png", "text/plain")).status).toBe(400);
    expect((await uploadLogo(Buffer.from("x"), "logo.png", "application/pdf")).status).toBe(400);
    expect((await uploadLogo(Buffer.from("falso png"), "logo.png", "image/png")).status).toBe(400);
    expect(await prismaDirect.systemConfig.count({ where: { key: "branding_logo" } })).toBe(0);
    const dir = await fs.readdir(brandDirectory).catch(() => [] as string[]);
    expect(dir).toEqual(before);
  });

  it("stores the uploaded logo, audits CONFIG_SET and serves it inline", async () => {
    const bytes = Buffer.from(PNG_BASE64, "base64");
    const res = await uploadLogo(bytes);
    expect(res.status).toBe(201);
    ownedLogo.add(res.body.source.ref);
    expect(res.body.source).toEqual({ kind: "upload", ref: expect.any(String) });
    expect(res.body.width).toBe(512);
    expect(res.body.height).toBe(188);

    const audits = await prismaDirect.auditLog.findMany({ where: { action: "CONFIG_SET" } });
    expect(audits.at(-1)?.actorUsername).toBe("data-admin");
    expect(JSON.stringify(audits.at(-1)?.details)).toContain("branding_logo");

    const meta = await http("GET", "/api/configs/public/brand-logo", undefined, null);
    expect(meta.body.source.kind).toBe("upload");
    const file = await http("GET", "/api/configs/public/brand-logo/file", undefined, null, true);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toContain("image/png");
    expect(file.headers["content-disposition"]).toContain("inline; filename=");

    // El tamaño configurado se aplica desde la clave (sin tocar el flujo de archivo).
    await prismaDirect.systemConfig.update({
      where: { key: "branding_logo" },
      data: {
        value: JSON.stringify({
          source: JSON.parse(res.body.source ? JSON.stringify(res.body.source) : "{}"),
          width: 320,
          height: 120,
        }),
      },
    });
    const sized = await http("GET", "/api/configs/public/brand-logo", undefined, null);
    expect(sized.body.width).toBe(320);
    expect(sized.body.height).toBe(120);
  });

  it("accepts a remote https URL, rejects http and validates 16–512 dimensions", async () => {
    const url = {
      source: { kind: "url", ref: "https://cdn.cliente.cl/logo.webp" },
      width: 256,
      height: 100,
    };
    expect((await http("POST", "/api/configs/branding_logo", { value: url })).status).toBe(200);
    const stored = await http("GET", "/api/configs/:key".replace(":key", "branding_logo"));
    expect(stored.body.source.ref).toBe("https://cdn.cliente.cl/logo.webp");

    const insecure = { ...url, source: { kind: "url", ref: "http://cliente.cl/logo.webp" } };
    const bad = await http("POST", "/api/configs/branding_logo", { value: insecure });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/HTTPS/);

    const outOfRange = await http("POST", "/api/configs/branding_logo", {
      value: { ...url, width: 8 },
    });
    expect(outOfRange.status).toBe(400);
    expect(outOfRange.body.message).toMatch(/píxeles/);

    const nulled = await http("POST", "/api/configs/branding_logo", { value: null });
    expect(nulled.status).toBe(200);
    // Tras restablecer: 200 + null (sin logo configurado).
    const reset = await http("GET", "/api/configs/public/brand-logo", undefined, null);
    expect(reset.status).toBe(200);
    expect(reset.body).toBeNull();
  });

  it("rejects Supervisor on meters routes and allows authenticated reads / admin-only writes on communications_content", async () => {
    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Supervisor" } });
    expect((await http("GET", "/api/meters")).status).toBe(403);
    expect((await http("POST", "/api/meters/bulk", [])).status).toBe(403);

    for (const role of ["Fiscalizador", "Supervisor", "Reloj_Control", "Administrador"] as const) {
      await prismaDirect.user.update({ where: { id: actorId }, data: { role } });
      const empty = await http("GET", "/api/configs/communications_content");
      expect(empty.status).toBe(200);
      expect(empty.body).toBeNull();
      expect(
        (await http("POST", "/api/configs/communications_content", { value: "Hola" })).status,
      ).toBe(403);
    }

    await prismaDirect.user.update({
      where: { id: actorId },
      data: { role: "Super_Administrador" },
    });
    expect(
      (await http("POST", "/api/configs/communications_content", { value: "Aviso importante" }))
        .status,
    ).toBe(200);

    await prismaDirect.user.update({ where: { id: actorId }, data: { role: "Fiscalizador" } });
    const readRes = await http("GET", "/api/configs/communications_content");
    expect(readRes.status).toBe(200);
    expect(readRes.body).toBe("Aviso importante");
  });
});
