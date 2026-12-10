import { describe, expect, it } from "vitest";
import {
  AssignedShiftSchema,
  CreateUserSchema,
  EmployeeQuerySchema,
  EmployeeSchema,
  ExportQuerySchema,
  ShiftPatternSchema,
  TimeRecordWriteSchema,
  UpdateUserSchema,
  UserQuerySchema,
} from "../src/models/schemas";

describe("Schema Smoke", () => {
  it("validates EmployeeSchema with a minimal valid payload", () => {
    const result = EmployeeSchema.safeParse({
      rut: "12345678",
      name: "Juan Perez",
      area: "Ops",
      workdayType: "Normal",
      status: "Activo",
      hireDate: "2025-01-15",
      birthDate: "1990-06-20",
    });

    expect(result.success).toBe(true);
  });

  it("validates EmployeeSchema without optional fields and requires area and workdayType", () => {
    const valid = EmployeeSchema.safeParse({
      rut: "12345678",
      name: "Juan Perez",
      area: "Ops",
      workdayType: "Normal",
    });
    expect(valid.success).toBe(true);

    const missingRequired = EmployeeSchema.safeParse({
      rut: "12345678",
      name: "Juan Perez",
    });
    expect(missingRequired.success).toBe(false);
  });

  it("enforces positive integer pagination and max pageSize in EmployeeQuerySchema and UserQuerySchema", () => {
    for (const schema of [EmployeeQuerySchema, UserQuerySchema]) {
      expect(schema.safeParse({ page: "1", pageSize: "200" }).success).toBe(true);
      expect(schema.safeParse({ page: "0", pageSize: "10" }).success).toBe(false);
      expect(schema.safeParse({ page: "-1", pageSize: "10" }).success).toBe(false);
      expect(schema.safeParse({ page: "abc", pageSize: "10" }).success).toBe(false);
      expect(schema.safeParse({ page: "1", pageSize: "0" }).success).toBe(false);
      expect(schema.safeParse({ page: "1", pageSize: "201" }).success).toBe(false);
    }
  });

  it("allows nullable employeeId and isArchived flag, rejects Archivado role and blank username in UpdateUserSchema", () => {
    expect(UpdateUserSchema.safeParse({ employeeId: null, isArchived: true }).success).toBe(true);
    // Spec 131: Archivado ya no es un rol asignable; es flag de cuenta.
    expect(UpdateUserSchema.safeParse({ role: "Archivado" }).success).toBe(false);
    expect(UpdateUserSchema.safeParse({ username: "   " }).success).toBe(false);
  });

  it("rejects invalid date formats in TimeRecordWriteSchema", () => {
    const result = TimeRecordWriteSchema.safeParse({
      employeeId: "emp-1",
      date: "15-01-2025",
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid roles in CreateUserSchema", () => {
    const invalidPayload = {
      username: "usuario1",
      ["pass" + "word"]: "123456",
      role: "SuperAdmin",
    };

    const result = CreateUserSchema.safeParse(invalidPayload);

    expect(result.success).toBe(false);
  });

  it("rejects missing or blank passwords in CreateUserSchema", () => {
    const missingPassword = CreateUserSchema.safeParse({
      username: "usuario1",
      role: "Supervisor",
    });
    expect(missingPassword.success).toBe(false);

    const blankPassword = CreateUserSchema.safeParse({
      username: "usuario1",
      password: "      ",
      role: "Supervisor",
    });

    expect(blankPassword.success).toBe(false);
    if (!blankPassword.success) {
      expect(blankPassword.error.issues).toContainEqual(
        expect.objectContaining({ message: "La contraseña es requerida" }),
      );
    }
  });

  it("validates ShiftPatternSchema with string dailySchedules", () => {
    const result = ShiftPatternSchema.safeParse({
      name: "Turno A",
      cycleLengthDays: 7,
      startDayOfWeek: 1,
      dailySchedules: "serialized",
      color: "#00AAFF",
      maxHoursPattern: 44,
    });

    expect(result.success).toBe(true);
  });

  it("validates AssignedShiftSchema without endDate", () => {
    const result = AssignedShiftSchema.safeParse({
      employeeId: "EMP-1001",
      shiftPatternId: "pattern-1",
      startDate: "2026-03-10",
    });

    expect(result.success).toBe(true);
  });

  it("rejects invalid date range in ExportQuerySchema", () => {
    const result = ExportQuerySchema.safeParse({
      startDate: "2025/01/01",
      endDate: "2025-01-31",
    });

    expect(result.success).toBe(false);
  });
});
