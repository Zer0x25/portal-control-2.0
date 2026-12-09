import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirstMock, createMock, auditLogMock, socketEmitMock } = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
  createMock: vi.fn(),
  auditLogMock: vi.fn(),
  socketEmitMock: vi.fn(),
}));

vi.mock("../../src/services/db", () => ({
  default: {
    user: {
      findFirst: findFirstMock,
      create: createMock,
    },
    // Sync RBAC (spec 124): sin catálogo sembrado la asignación es no-op.
    role: { findUnique: vi.fn(async () => null) },
    userRoleAssignment: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async () => ({})),
    },
  },
}));

vi.mock("../../src/services/auditService", () => ({
  auditService: {
    log: auditLogMock,
  },
}));

vi.mock("../../src/services/socketService", () => ({
  SocketService: {
    emit: socketEmitMock,
  },
}));

import { UserService } from "../../src/services/UserService";

describe("UserService.ensureEmployeeUser", () => {
  let service: UserService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UserService();
  });

  it("creates a linked user with default password when employee has none", async () => {
    findFirstMock.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    createMock.mockImplementation(async ({ data }) => ({
      id: "user-1",
      username: data.username,
      passwordHash: data.passwordHash,
      role: data.role,
      employeeId: data.employeeId,
      isForcePasswordChange: data.isForcePasswordChange,
      mfaEnabled: false,
      lastLogin: null,
      createdAt: new Date("2026-10-01T00:00:00Z"),
      updatedAt: new Date("2026-10-01T00:00:00Z"),
    }));

    const result = await service.ensureEmployeeUser(
      {
        employeeId: "EMP-1001",
        fullName: "Ana Perez",
      },
      "admin",
    );

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          username: "aperez",
          employeeId: "EMP-1001",
          isForcePasswordChange: true,
        }),
      }),
    );
    expect(bcrypt.compareSync("123456", createMock.mock.calls[0][0].data.passwordHash)).toBe(true);
    expect(result).not.toHaveProperty("passwordHash");
    expect(result.employeeId).toBe("EMP-1001");
    expect(result.mustChangePassword).toBe(true);
    expect(auditLogMock).toHaveBeenCalled();
    expect(socketEmitMock).toHaveBeenCalledWith(
      "user:updated",
      expect.objectContaining({ username: "aperez" }),
    );
  });

  it("returns existing linked user without creating duplicates", async () => {
    findFirstMock.mockResolvedValueOnce({
      id: "user-1",
      username: "aperez",
      role: "Usuario",
      employeeId: "EMP-1001",
      isForcePasswordChange: false,
      mfaEnabled: false,
      lastLogin: null,
      createdAt: new Date("2026-10-01T00:00:00Z"),
      updatedAt: new Date("2026-10-01T00:00:00Z"),
    });

    const result = await service.ensureEmployeeUser(
      {
        employeeId: "EMP-1001",
        fullName: "Ana Perez",
      },
      "admin",
    );

    expect(createMock).not.toHaveBeenCalled();
    expect(result.employeeId).toBe("EMP-1001");
    expect(result.username).toBe("aperez");
  });
});
