# Plan técnico — Spec 126: Matriz RBAC v3 (páginas y contextual)

## Estrategia

### Fase 1 — Backend: catálogo, etiquetado condicional y exports

1. **Catálogo** (`catalog.ts`): nuevos permisos
   - `pages.dashboard` [SA, AD, RC] — "Acceder al Dashboard principal"
   - `pages.supervisor` [SA, AD, SU] — "Acceder al panel del Supervisor"
   - `pages.communications` [SA, AD, SU, RC, FI] — "Acceder a Comunicaciones"
   - `pages.workerPortal` [US, SA] — "Acceder al Portal del trabajador" (SA por invariante staff; ver spec)
   - `records.export` ALL_AUTH — "Exportar reportes de jornadas (PDF/Excel)" (categoría `records`)
2. **Hook condicional** (`guard.ts`): `conditionalPermission(permission, note)`
   devuelve un `onRequestHookHandler` no-op etiquetado con `requiredPermissions`
   y `permissionNote`. Solo documenta; la decisión real sigue en el handler.
3. **Índice** (`routeIndex.ts` + `app.ts`): `PermissionRouteEntry.note?: string`;
   `getHookNote()` defensivo; `onRoute` lo captura junto a los permisos.
4. **Rutas**:
   - `PUT /api/employees/:id`: `conditionalPermission("employees.write", "o el propio empleado vía kiosco (solo su PIN)")`
   - `PUT /api/users/:id`: `conditionalPermission("users.write", "o el propio usuario (solo su contraseña)")`
   - Exports `calendar-pdf|report-pdf|report-excel`: `elevated("records.export")` (helper existente en el módulo).
5. **Snapshot**: regenerar el snapshot rol×permiso y revisar que el diff sea solo los 5 permisos nuevos.

### Fase 2 — Frontend: páginas por permiso

1. **Fallback** (`utils/permissions.ts`): agregar los `pages.*` a cada rol de
   `ROLE_FALLBACK` con los defaults del catálogo (sesiones pre-spec-126).
2. **Guards** (`App.tsx`): los 4 `requiredRoles` pasan a
   `requiredPermissions={["pages.…"]}`.
3. **Redirect** (`routeUtils.ts`): `getDefaultRouteForRole` → decisión desde el
   sujeto `{role, permissions}` con `hasPermission`, preservando el mapeo:
   workerPortal-sin-dashboard/supervisor → portal; supervisor-sin-dashboard →
   panel supervisor; sin ninguno de los tres → time-control (Fiscalizador);
   resto → dashboard o supervisor según control interno. Actualizar callers
   (`ProtectedRoute`, `LoginPage`, `usePersistentLayoutController`, `NotFoundPage`) y tests.
4. **Sidebar** (`sidebarMenu.ts`):
   - Rama worker: `pages.workerPortal && !pages.dashboard && !pages.supervisor`.
   - Rama auditor (derivada, sin rol): `audit.read && !pages.dashboard && !pages.supervisor && !pages.workerPortal`; ítem Comunicaciones gateado por `pages.communications`.
   - Ítem Inicio: `pages.dashboard`; Supervisión: `pages.supervisor`; Comunicados (rama principal): `pages.communications`.
5. **Vista Rutas**: mostrar `note` como texto muted «Condicional: …» junto a los permisos.

### Fase 3 — Cierre

- `validate:ci` backend/frontend, stories en verde, staging reconstruido con
  verificación por rol (payload `pages.*` de SA y Usuario; exports y PUTs etiquetados).
- Docs: gobernanza §5 y wiki.

## Archivos a tocar

| Archivo                                                       | Cambio                                                             |
| :------------------------------------------------------------ | :----------------------------------------------------------------- |
| `backend/src/platform/fastify/permissions/catalog.ts`         | 5 permisos nuevos                                                  |
| `backend/src/platform/fastify/permissions/guard.ts`           | `conditionalPermission`                                            |
| `backend/src/platform/fastify/permissions/routeIndex.ts`      | `note?` + `getHookNote`                                            |
| `backend/src/platform/fastify/permissions/index.ts`           | Exportar factory                                                   |
| `backend/src/platform/fastify/app.ts`                         | Capturar `note` en `onRoute`                                       |
| `backend/src/modules/employees/http/routes.ts`                | PUT condicional etiquetado                                         |
| `backend/src/modules/users/http/routes.ts`                    | PUT condicional etiquetado                                         |
| `backend/src/modules/importExport/http/routes.ts`             | `records.export` en 3 GET                                          |
| `backend/src/services/permissions/permissionMatrixService.ts` | (sin cambio: `routes` ya viaja)                                    |
| `backend/tests/...`                                           | Snapshot catálogo, unit hook condicional, integración exports/PUTs |
| `frontend/src/utils/permissions.ts`                           | Fallback `pages.*` por rol                                         |
| `frontend/src/utils/routeUtils.ts` (+ tests)                  | Redirect por permiso                                               |
| `frontend/src/App.tsx`                                        | 4 guards a `requiredPermissions`                                   |
| `frontend/src/hooks/layout/sidebarMenu.ts`                    | Ítems derivados de `pages.*`                                       |
| `frontend/src/features/governance/...`                        | Nota condicional en vista Rutas (+ types)                          |
| `frontend/src/tests/...`                                      | Tests afectados actualizados                                       |

## Contratos afectados

- Payload de sesión: `permissions[]` suma los permisos nuevos (aditivo).
- `GET /api/admin/permissions/matrix`: entradas `routes[]` pueden traer `note`.
- Exports: ahora exigen `records.export` (403 para token kiosco, que nunca los usó).

## Riesgos y rollback

- **Doble superficie de verdad**: los defaults `pages.*` deben espejar los
  `requiredRoles` actuales; el snapshot del catálogo y los tests de ruta lo fijan.
- **Sesiones viejas sin `pages.*`**: el fallback por rol las cubre hasta el re-login.
- Rollback: revert; el seed no borra los permisos creados (quedan inertes si se revierte el código, igual que en spec 124).
