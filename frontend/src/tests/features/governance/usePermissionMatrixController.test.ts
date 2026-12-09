import { describe, expect, it } from "vitest";
import {
  buildAccessSimulation,
  buildMatrixCsv,
  buildPermissionKinds,
  buildRolesByPermission,
  buildRoutesByPermission,
  buildSeparationOfDutiesWarnings,
  filterPermissions,
  routeKind,
  staleUsageLabel,
} from "../../../features/governance/hooks/usePermissionMatrixController";
import type {
  PermissionMatrixData,
  PermissionRouteEntry,
} from "../../../services/permissionMatrixService";

const routes: PermissionRouteEntry[] = [
  { method: "GET", url: "/api/records", authenticated: true, permissions: ["records.read"] },
  { method: "POST", url: "/api/records", authenticated: true, permissions: ["records.write"] },
  {
    method: "DELETE",
    url: "/api/records/:id",
    authenticated: true,
    permissions: ["records.write"],
  },
  { method: "GET", url: "/api/health", authenticated: false, permissions: [] },
];

const permissions: PermissionMatrixData["permissions"] = [
  {
    key: "records.read",
    description: "Listar jornadas",
    category: "records",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "records.write",
    description: "Editar jornadas",
    category: "records",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "admin.restore",
    description: "Restaurar respaldo",
    category: "admin",
    requiresMfa: true,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "permissions.manage",
    description: "Modificar la matriz",
    category: "permissions",
    requiresMfa: true,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "audit.read",
    description: "Ver auditoría",
    category: "audit",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "users.write",
    description: "Editar usuarios",
    category: "users",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "pages.workerPortal",
    description: "Portal del trabajador",
    category: "pages",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
  {
    key: "records.export",
    description: "Exportar reportes",
    category: "records",
    requiresMfa: false,
    usage: { lastUsedAt: null, useCount: 0 },
  },
];

describe("permission matrix derived data (spec 125)", () => {
  it("clasifica métodos en lectura y escritura", () => {
    expect(routeKind("GET")).toBe("read");
    expect(routeKind("HEAD")).toBe("read");
    expect(routeKind("POST")).toBe("write");
    expect(routeKind("DELETE")).toBe("write");
  });

  it("agrupa rutas por permiso e ignora rutas sin permiso", () => {
    const byPermission = buildRoutesByPermission(routes);
    expect(byPermission["records.write"]).toHaveLength(2);
    expect(byPermission["records.read"]).toHaveLength(1);
    expect(Object.keys(byPermission)).not.toContain("");
  });

  it("deriva roles habilitados por permiso", () => {
    const roles: PermissionMatrixData["roles"] = [
      {
        key: "Super_Administrador",
        name: "Super_Administrador",
        permissions: ["records.read", "records.write"],
      },
      { key: "Usuario", name: "Usuario", permissions: ["records.read"] },
    ];
    const byPermission = buildRolesByPermission(roles);
    expect(byPermission["records.write"]).toEqual(["Super_Administrador"]);
    expect(byPermission["records.read"]).toEqual(["Super_Administrador", "Usuario"]);
  });

  it("calcula kinds lectura/escritura por permiso", () => {
    const kinds = buildPermissionKinds(buildRoutesByPermission(routes));
    expect(kinds["records.read"]).toEqual({ read: true, write: false });
    expect(kinds["records.write"]).toEqual({ read: false, write: true });
  });

  it("filtra por búsqueda en descripción, clave y ruta", () => {
    const routesByPermission = buildRoutesByPermission(routes);
    const kinds = buildPermissionKinds(routesByPermission);
    const byDescription = filterPermissions(permissions, {
      query: "restaurar",
      filter: "all",
      routesByPermission,
      kinds,
    });
    expect(byDescription.map((p) => p.key)).toEqual(["admin.restore"]);
    const byRoute = filterPermissions(permissions, {
      query: "api/records",
      filter: "all",
      routesByPermission,
      kinds,
    });
    expect(byRoute.map((p) => p.key)).toEqual(["records.read", "records.write"]);
  });

  it("filtra por tipo: escritura y sensibles MFA", () => {
    const routesByPermission = buildRoutesByPermission(routes);
    const kinds = buildPermissionKinds(routesByPermission);
    const writes = filterPermissions(permissions, {
      query: "",
      filter: "write",
      routesByPermission,
      kinds,
    });
    expect(writes.map((p) => p.key)).toEqual(["records.write"]);
    const sensitive = filterPermissions(permissions, {
      query: "",
      filter: "sensitive",
      routesByPermission,
      kinds,
    });
    expect(sensitive.map((p) => p.key)).toEqual(["admin.restore", "permissions.manage"]);
  });
});

describe("simulador de acceso efectivo (spec 127)", () => {
  it("deriva páginas y separa rutas de lectura/escritura accesibles (AC1)", () => {
    const simulation = buildAccessSimulation(routes, ["records.read", "pages.workerPortal"]);
    expect(simulation.pages).toEqual(["pages.workerPortal"]);
    expect(simulation.readRoutes.map((r) => `${r.method} ${r.url}`)).toEqual(["GET /api/records"]);
    expect(simulation.writeRoutes).toEqual([]);
  });

  it("cuenta las rutas sin permiso aparte, sin inflar las de permiso (AC2)", () => {
    const simulation = buildAccessSimulation(routes, ["records.write"]);
    expect(simulation.openRoutes.map((r) => r.url)).toEqual(["/api/health"]);
    expect(simulation.writeRoutes).toHaveLength(2);
    expect(simulation.readRoutes).toEqual([]);
  });
});

describe("alertas SoD (spec 127)", () => {
  it("alerta peligro si un rol no administrador recibe permissions.manage (AC3)", () => {
    const warnings = buildSeparationOfDutiesWarnings(
      "Usuario",
      ["permissions.manage", "pages.workerPortal"],
      permissions,
    );
    expect(warnings.map((w) => w.id)).toContain("manage-outside-admin");
    expect(warnings.find((w) => w.id === "manage-outside-admin")?.level).toBe("danger");
  });

  it("alerta punto ciego de auditoría y rol sin páginas (AC4)", () => {
    const warnings = buildSeparationOfDutiesWarnings("Supervisor", ["users.write"], permissions);
    expect(warnings.map((w) => w.id)).toContain("audit-blind-spot");
    expect(warnings.map((w) => w.id)).toContain("no-pages");
  });

  it("alerta Fiscalizador sin audit.read y export sin read", () => {
    const warnings = buildSeparationOfDutiesWarnings(
      "Fiscalizador",
      ["records.export", "pages.dashboard"],
      permissions,
    );
    expect(warnings.map((w) => w.id)).toContain("fiscalizador-blind");
    expect(warnings.map((w) => w.id)).toContain("export-without-read");
  });

  it("un administrador completo no genera alertas falsas (AC4)", () => {
    const full = permissions.map((p) => p.key);
    expect(buildSeparationOfDutiesWarnings("Super_Administrador", full, permissions)).toEqual([]);
    expect(buildSeparationOfDutiesWarnings("Administrador", full, permissions)).toEqual([]);
  });
});

describe("export CSV de la matriz (spec 127)", () => {
  it("emite una fila por permiso con columnas por rol y escape correcto (AC5)", () => {
    const matrix: PermissionMatrixData = {
      source: "db",
      permissions: [
        {
          key: "records.read",
          description: 'Listar, consultar "jornadas"',
          category: "records",
          requiresMfa: false,
          usage: { lastUsedAt: null, useCount: 0 },
        },
        {
          key: "admin.restore",
          description: "Restaurar respaldo",
          category: "admin",
          requiresMfa: true,
          usage: { lastUsedAt: "2026-11-01T09:00:00.000Z", useCount: 7 },
        },
      ],
      roles: [
        { key: "Super_Administrador", name: "SA", permissions: ["records.read", "admin.restore"] },
        { key: "Usuario", name: "Usuario", permissions: ["records.read"] },
      ],
      routes,
    };
    const csv = buildMatrixCsv(matrix, buildRoutesByPermission(routes));
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe(
      "permission,description,category,requires_mfa,read_routes,write_routes,last_used_at,use_count,Super_Administrador,Usuario",
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('records.read,"Listar, consultar ""jornadas""",records,0,1,0,,0,1,1');
    expect(lines[2]).toBe(
      "admin.restore,Restaurar respaldo,admin,1,0,0,2026-11-01T09:00:00.000Z,7,1,0",
    );
  });
});

describe("antigüedad de uso de permisos (spec 128)", () => {
  const now = new Date("2026-12-09T00:00:00Z");
  const meta = (
    key: string,
    category: string,
    usage: PermissionMatrixData["permissions"][number]["usage"],
  ): PermissionMatrixData["permissions"][number] => ({
    key,
    description: key,
    category,
    requiresMfa: false,
    usage,
  });

  it("marca sin registro y >90 días, pero no un uso reciente (AC4)", () => {
    expect(
      staleUsageLabel(meta("records.read", "records", { lastUsedAt: null, useCount: 0 }), now),
    ).toBe("Sin uso registrado");
    expect(
      staleUsageLabel(
        meta("records.write", "records", { lastUsedAt: "2026-08-15T00:00:00Z", useCount: 3 }),
        now,
      ),
    ).toBe("Sin uso hace 116d");
    expect(
      staleUsageLabel(
        meta("records.read", "records", { lastUsedAt: "2026-12-01T00:00:00Z", useCount: 9 }),
        now,
      ),
    ).toBeNull();
  });

  it("nunca marca permisos de páginas (no pasan por el guard)", () => {
    expect(
      staleUsageLabel(meta("pages.dashboard", "pages", { lastUsedAt: null, useCount: 0 }), now),
    ).toBeNull();
  });

  it("el filtro «unused» conserva exactamente los marcados (AC5)", () => {
    const pool = [
      meta("records.read", "records", { lastUsedAt: "2026-12-01T00:00:00Z", useCount: 1 }),
      meta("records.write", "records", { lastUsedAt: null, useCount: 0 }),
      meta("pages.dashboard", "pages", { lastUsedAt: null, useCount: 0 }),
    ];
    const filtered = filterPermissions(pool, {
      query: "",
      filter: "unused",
      routesByPermission: {},
      kinds: {},
      now,
    });
    expect(filtered.map((p) => p.key)).toEqual(["records.write"]);
  });
});
