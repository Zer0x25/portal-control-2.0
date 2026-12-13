import { describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  auditLog: {
    create: vi.fn(),
  },
}));

vi.mock("../../src/services/db", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { auditService, getAuditWriteFailureCount } from "../../src/services/auditService";
import { logger } from "../../src/utils/logger";

describe("auditService.log write failures (spec 155)", () => {
  it("swallows the error, counts it, logs structured and never touches console", async () => {
    mockPrisma.auditLog.create.mockRejectedValueOnce(new Error("db down"));
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const before = getAuditWriteFailureCount();

    await expect(
      auditService.log({
        actorUsername: "admin",
        action: "SOME_ACTION",
        category: "OPERATIONS",
        details: { ok: true },
      }),
    ).resolves.toBeUndefined();

    expect(getAuditWriteFailureCount()).toBe(before + 1);
    expect(errorSpy).toHaveBeenCalledWith(
      "Error creating audit log",
      expect.any(Error),
      expect.objectContaining({ action: "SOME_ACTION" }),
    );
    expect(consoleSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
    consoleSpy.mockRestore();
  });
});
