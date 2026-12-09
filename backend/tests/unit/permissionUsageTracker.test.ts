import { describe, expect, it, vi } from "vitest";
import {
  PermissionUsageTracker,
  type PermissionUsageEntry,
  type PermissionUsageSink,
} from "../../src/services/permissions/permissionUsageTracker";

const makeSink = () => {
  const calls: PermissionUsageEntry[][] = [];
  const sink: PermissionUsageSink = {
    record: vi.fn(async (entries) => {
      calls.push(entries);
    }),
  };
  return { sink, calls };
};

describe("tracker de uso de permisos (spec 128, AC1–AC2)", () => {
  it("acumula por clave conservando el último uso y vuelca al hacer flush", async () => {
    const { sink, calls } = makeSink();
    const tracker = new PermissionUsageTracker(sink, 60_000);
    const t1 = new Date("2026-12-09T10:00:00Z");
    const t2 = new Date("2026-12-09T11:00:00Z");
    tracker.record("records.read", t1);
    tracker.record("records.read", t2);
    tracker.record("records.write", t1);
    expect(tracker.pendingCount()).toBe(2);

    await tracker.flush();

    expect(sink.record).toHaveBeenCalledTimes(1);
    expect(calls[0]).toEqual(
      expect.arrayContaining([
        { permissionKey: "records.read", lastUsedAt: t2, count: 2 },
        { permissionKey: "records.write", lastUsedAt: t1, count: 1 },
      ]),
    );
    expect(tracker.pendingCount()).toBe(0);
  });

  it("un flush fallido restaura el buffer y el siguiente intento vuelca todo (AC2)", async () => {
    let shouldFail = true;
    const received: PermissionUsageEntry[] = [];
    const sink: PermissionUsageSink = {
      record: vi.fn(async (entries) => {
        if (shouldFail) throw new Error("BD caída");
        received.push(...entries);
      }),
    };
    const tracker = new PermissionUsageTracker(sink, 60_000);
    tracker.record("records.read");
    tracker.record("records.read");

    await tracker.flush();
    expect(tracker.pendingCount()).toBe(1);

    tracker.record("records.read");
    shouldFail = false;
    await tracker.flush();

    expect(received).toEqual([
      { permissionKey: "records.read", lastUsedAt: expect.any(Date), count: 3 },
    ]);
    expect(tracker.pendingCount()).toBe(0);
  });

  it("flush sin pendientes no llama al sink; stop vuelca lo acumulado", async () => {
    const { sink, calls } = makeSink();
    const tracker = new PermissionUsageTracker(sink, 60_000);
    await tracker.flush();
    expect(sink.record).not.toHaveBeenCalled();

    tracker.record("audit.read");
    await tracker.stop();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]?.permissionKey).toBe("audit.read");
  });

  it("un segundo flush concurrente no duplica el volcado", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sink: PermissionUsageSink = { record: vi.fn(async () => gate) };
    const tracker = new PermissionUsageTracker(sink, 60_000);
    tracker.record("records.read");

    const first = tracker.flush();
    const second = tracker.flush();
    release();
    await Promise.all([first, second]);

    expect(sink.record).toHaveBeenCalledTimes(1);
  });
});
