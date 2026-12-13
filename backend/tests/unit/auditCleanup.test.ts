import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  auditLog: {
    deleteMany: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../../src/services/db", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

import { auditService } from "../../src/services/auditService";

type WhereClause = {
  OR?: Array<{
    category?: string | { not?: string } | null;
    timestamp?: { lt: Date };
  }>;
};

describe("auditService.cleanup legal floor (spec 155)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.auditLog.deleteMany.mockResolvedValue({ count: 3 });
  });

  it("never deletes CTRL_HOURS younger than the 5-year legal retention", async () => {
    const before = new Date();
    const result = await auditService.cleanup(1);
    expect(result.count).toBe(3);

    const where = mockPrisma.auditLog.deleteMany.mock.calls[0][0].where as WhereClause;
    expect(where.OR).toHaveLength(3);

    const ctrlClause = where.OR!.find((c) => c.category === "CTRL_HOURS");
    const otherClause = where.OR!.find(
      (c) => typeof c.category === "object" && c.category !== null && "not" in c.category,
    );
    expect(ctrlClause).toBeDefined();
    expect(otherClause).toBeDefined();

    const ctrlCutoff = ctrlClause!.timestamp!.lt;
    const otherCutoff = otherClause!.timestamp!.lt;
    // El corte de CTRL_HOURS es ~60 meses antes; el resto, ~1 mes.
    const monthsBetween = (a: Date, b: Date) =>
      (a.getFullYear() - b.getFullYear()) * 12 + (a.getMonth() - b.getMonth());
    expect(monthsBetween(before, ctrlCutoff)).toBe(60);
    expect(monthsBetween(before, otherCutoff)).toBe(1);
    expect(ctrlCutoff.getTime()).toBeLessThan(otherCutoff.getTime());
  });

  it("applies a longer manual window to CTRL_HOURS when months exceeds the legal floor", async () => {
    await auditService.cleanup(72);
    const where = mockPrisma.auditLog.deleteMany.mock.calls[0][0].where as WhereClause;
    const ctrlClause = where.OR!.find((c) => c.category === "CTRL_HOURS");
    const now = new Date();
    const ctrlCutoff = ctrlClause!.timestamp!.lt;
    const monthsBetween =
      (now.getFullYear() - ctrlCutoff.getFullYear()) * 12 +
      (now.getMonth() - ctrlCutoff.getMonth());
    expect(monthsBetween).toBe(72);
  });
});
