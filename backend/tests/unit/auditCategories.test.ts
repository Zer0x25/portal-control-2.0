import { describe, expect, it } from "vitest";
import {
  ALL_KNOWN_AUDIT_CATEGORIES,
  AUDIT_CATEGORIES,
  AUDIT_RETENTION_POLICY,
  isAuditCategory,
  toAuditCategory,
} from "../../src/services/auditCategories";

describe("auditCategories taxonomy (spec 155)", () => {
  it("defines a closed, duplicate-free canonical category list", () => {
    expect(new Set(AUDIT_CATEGORIES).size).toBe(AUDIT_CATEGORIES.length);
    expect([...AUDIT_CATEGORIES].sort()).toEqual(
      [
        "API",
        "AUTH",
        "AUTH_ERROR",
        "CONFIG",
        "CTRL_HOURS",
        "CTRL_INTERNO_DB",
        "DATA",
        "OPERATIONS",
        "SECURITY",
        "SHIFT_MGMT",
        "SYSTEM",
        "SYSTEM_ERROR",
        "USER_MGMT",
      ].sort(),
    );
  });

  it("retention policy partitions every known category exactly once", () => {
    const policy = AUDIT_RETENTION_POLICY;
    const partitioned = [
      ...policy.legalCategories,
      ...policy.adminCategories,
      ...policy.infraCategories,
    ];
    expect(new Set(partitioned).size).toBe(partitioned.length);
    expect([...partitioned].sort()).toEqual([...ALL_KNOWN_AUDIT_CATEGORIES].sort());
    // El legado SEGURIDAD purga con el bucket de administración, sin producirse más.
    expect(policy.adminCategories).toContain("SEGURIDAD");
    expect(AUDIT_CATEGORIES).not.toContain("SEGURIDAD");
    expect(policy.legalCategories).toEqual(["CTRL_HOURS"]);
    expect(policy.fallbackMonths).toBeGreaterThan(0);
  });

  it("normalizes external categories: known passthrough, unknown or legacy to DATA", () => {
    expect(isAuditCategory("CTRL_HOURS")).toBe(true);
    expect(isAuditCategory("SEGURIDAD")).toBe(false);
    expect(toAuditCategory("SECURITY")).toBe("SECURITY");
    expect(toAuditCategory("SEGURIDAD")).toBe("DATA");
    expect(toAuditCategory("WHATEVER")).toBe("DATA");
  });
});
