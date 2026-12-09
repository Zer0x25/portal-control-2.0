import { describe, expect, it } from "vitest";
import {
  buildPermissionKinds,
  buildRolesByPermission,
  buildRoutesByPermission,
  filterPermissions,
  routeKind,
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
  { key: "records.read", description: "Listar jornadas", category: "records", requiresMfa: false },
  { key: "records.write", description: "Editar jornadas", category: "records", requiresMfa: false },
  { key: "admin.restore", description: "Restaurar respaldo", category: "admin", requiresMfa: true },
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
    expect(sensitive.map((p) => p.key)).toEqual(["admin.restore"]);
  });
});
