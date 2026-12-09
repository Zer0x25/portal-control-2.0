# Plan 124: Permisos RBAC híbridos

Spec: `./spec.md`. Constitución: `../constitution.md`. ADR:
`docs/adr/0036-permisos-rbac.md`.

## Estrategia

Flywheel de migración sin cambio de comportamiento hasta la Fase 4:

1. **Fase 0 — Matriz vigente (línea base).** La extracción rol×recurso de las
   rutas actuales (tabla de equivalencia abajo) queda como snapshot esperado;
   ningún default del catálogo se inventa: cada permiso nace de una lista real.
2. **Fase 1 — Catálogo + resolver en código.** `platform/fastify/permissions/`:
   catálogo tipado (`recurso:acción`, metadatos, `requiresMfa`), defaults por
   rol legacy, `PermissionResolver` (interfaz) con implementación `code`,
   extensión de `AuthUser.permissions` y factory `requirePermission(...)`.
   Tests: snapshot AC3 y guard AC2.
3. **Fase 2 — Migración de guards módulo a módulo.** Cada plugin reemplaza su
   guard local por `requirePermission` con el permiso equivalente; se
   eliminan literales de rol. Residuales de servicio también se expresan como
   permiso: `users.write` conserva la regla "Administrador no toca
   Super_Administrador" como chequeo de servicio adicional (no de ruta);
   `configs.readSensitive` reemplaza `isElevated` de `ConfigService`;
   `eventPolicy` pasa a sets derivados del catálogo. Sin tocar BD todavía.
4. **Fase 3 — Persistencia.** Schema expand-only + migración `--create-only`
   auditada (skill prisma-migration-safeguard), seed idempotente desde el
   catálogo + backfill `User.role` → `UserRoleAssignment`, `DbPermissionResolver`
   con caché por `PermissionRevision`, switch `PERMISSIONS_SOURCE=db`.
5. **Fase 4 — API de matriz.** `GET /api/admin/permissions/matrix`,
   `PUT /api/admin/permissions/roles/:roleKey` (diff completo del rol),
   protegidos por `permissions.manage`; auditoría antes/después; bump de
   revisión transaccional; guarda del último `Super_Administrador` efectivo.
   Registrar operaciones OpenAPI y regenerar Swagger/SDK (`check:sdk`),
   actualizar `routeManifest` si aplica.
6. **Fase 5 — Frontend.** `useEffectivePermissions` (login/me), `ProtectedRoute`
   por permiso, sidebar y acciones por permiso; pantalla de matriz en
   gobernanza (solo `permissions.manage`) con story de Storybook.
7. **Fase 6 — Endurecimiento y docs.** Activar `requiresMfa` en permisos
   sensibles (tarea separada, con su propio criterio de rollback), promover
   ADR a Aceptado-implementado, actualizar flujo de gobernanza y wiki.

## Tabla de equivalencia (matriz vigente → permisos por defecto)

Referencia de extracción 2026-12-09 desde `backend/src/modules/*/http/routes.ts`.
SA=`Super_Administrador`, AD=`Administrador`, SU=`Supervisor`, RC=`Reloj_Control`,
FI=`Fiscalizador`, US=`Usuario`, AUTH=cualquier autenticado (incl. US).

| Recurso (módulo)           | Lectura                                                           | Escritura / comando                                          | Fuente actual                                                  |
| -------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| admin/*                    | SA                                                                | SA                                                           | `admin/http/routes.ts:16-20`                                   |
| maintenance/*              | SA                                                                | SA                                                           | `maintenance/http/routes.ts:18-22`                             |
| audit (`/api/audit-logs*`) | SA AD FI                                                          | SA AD                                                        | `audit/http/routes.ts:18-33`                                   |
| auth MFA setup             | —                                                                 | SA                                                           | `auth/http/routes.ts:38-41`, `auth/application/flows.ts:85`    |
| configs                    | AUTH (oculta sensibles si no SA/AD)                               | SA (POST `:key`, company-policy, brand-logo)                 | `configs/http/routes.ts:27-32`, `ConfigService.ts:36,70`       |
| corrections                | AUTH                                                              | crear: AUTH; resolver estado: SA AD SU                       | `corrections/http/routes.ts:21-30`                             |
| email + scheduled-reports  | SA AD                                                             | SA AD                                                        | `emailReports/http/routes.ts:21-27`                            |
| employees                  | AUTH                                                              | SA AD SU RC (incl. bulk y export)                            | `employees/http/routes.ts:33-43,105`                           |
| holidays                   | AUTH                                                              | SA AD SU                                                     | `holidays/http/routes.ts:37,49-51`                             |
| import/export              | AUTH (subconjunto)                                                | SA AD SU RC (rutas elevated)                                 | `importExport/http/routes.ts:25-34`                            |
| kpis                       | SA AD SU RC                                                       | SA AD SU RC                                                  | `kpis/http/routes.ts:13-22`                                    |
| leaves                     | SA AD SU RC FI                                                    | SA AD SU                                                     | `leaves/http/routes.ts:9-34`                                   |
| meters                     | SA AD RC                                                          | SA AD RC                                                     | `meters/http/routes.ts:15-22`                                  |
| notes                      | SA AD SU RC                                                       | SA AD SU RC                                                  | `notes/http/routes.ts:13-22`                                   |
| records                    | AUTH (indicators: SA AD SU RC FI; integridad: SA AD SU RC)        | punch: AUTH excepto FI/SU; escritura: SA AD RC               | `records/http/routes.ts:41-72,88-103`                          |
| shift-reports              | SA AD RC                                                          | SA AD RC                                                     | `shiftReports/http/routes.ts:18-25,50-51`                      |
| shifts                     | AUTH                                                              | SA AD SU                                                     | `shifts/http/routes.ts:29-36`                                  |
| users                      | SA AD                                                             | SA AD (+ regla servicio: AD no crea/edita/elimina/asigna SA) | `users/http/routes.ts:27-35`, `UserService.ts:174-180,250-252` |
| health detallado           | SA (con token)                                                    | —                                                            | `platform/fastify/app.ts:259-260`                              |
| realtime                   | auditViewers SA AD FI; supervisores SA AD SU RC; propios al dueño | —                                                            | `realtime/application/eventPolicy.ts:10-35`                    |

Notas de equivalencia: `records.punch` admite hoy a `Usuario` (el deny es
solo FI/SU); `meters` y `shiftReports` **excluyen** a `Supervisor`; `leaves.read`
excluye a `Usuario` a nivel ruta. El catálogo reproduce estas listas tal
cual; corregirlas es decisión de negocio posterior, no de esta migración.

## Archivos a tocar

| Archivo                                                                                          | Cambio                                                                                                   |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `backend/src/platform/fastify/permissions/catalog.ts`                                            | Nuevo: permisos, metadatos, defaults por rol legacy (Fase 1)                                             |
| `backend/src/platform/fastify/permissions/resolver.ts`                                           | Nuevo: interfaz + resolver `code`; luego `db` con caché por revisión (Fases 1, 3)                        |
| `backend/src/platform/fastify/permissions/guard.ts`                                              | Nuevo: `requirePermission(...)` / `requireAnyPermission` (Fase 1)                                        |
| `backend/src/platform/fastify/app.ts`                                                            | Inyectar resolver; resolver `permissions` en authenticate; health por `health.readDetailed` (Fases 1, 2) |
| `backend/src/modules/auth/application/authenticate.ts`                                           | `AuthUser.permissions?: string[]` (Fase 1)                                                               |
| `backend/src/modules/*/http/routes.ts` (18 módulos)                                              | Guard local → `requirePermission` (Fase 2)                                                               |
| `backend/src/services/UserService.ts`, `ConfigService.ts`                                        | Residuales como permiso + regla de servicio (Fase 2)                                                     |
| `backend/src/modules/realtime/application/eventPolicy.ts`                                        | Sets desde catálogo (Fase 2)                                                                             |
| `backend/prisma/schema.prisma` + `migrations/*_permisos_rbac/`                                   | Modelos nuevos expand-only (Fase 3)                                                                      |
| `backend/prisma/seed.ts` (o seed dedicado idempotente)                                           | Sembrar catálogo + backfill (Fase 3)                                                                     |
| `backend/src/modules/admin/http/routes.ts` + flows                                               | Endpoints de matriz, auditoría, revisión (Fase 4)                                                        |
| `backend/src/platform/openapi/operations.ts`, `docs/swagger.json`                                | Operaciones nuevas; regenerar y `check:sdk` (Fase 4)                                                     |
| `frontend/src/types/api-schema.ts`                                                               | Regenerado por SDK (Fase 4)                                                                              |
| `frontend`: `router/ProtectedRoute.tsx`, `hooks/layout/sidebarMenu.ts`, `App.tsx`, hooks por rol | Consumo por permiso efectivo (Fase 5)                                                                    |
| `frontend/src/features/governance/*`                                                             | Pantalla matriz (Fase 5) + story                                                                         |
| `docs/adr/0036-permisos-rbac.md`, `wiki/Autenticacion-y-Seguridad.md`                            | Promoción y doc (Fase 6)                                                                                 |

## Contratos afectados

- HTTP nuevos: `GET /api/admin/permissions/matrix`,
  `PUT /api/admin/permissions/roles/:roleKey` (muta matriz completa del rol
  con diff; validado por Zod, `isRequestValidator`).
- `AuthUser.permissions` (interno, no JWT): sin cambio de wire en login salvo
  el agregado en respuestas de identidad si el frontend lo consume (Fase 5).
- Prisma: 5 tablas nuevas (`permissions`, `roles`, `role_permissions`,
  `user_role_assignments`, `permission_revision`); sin alterar `users`.
- Sin cambios en rutas existentes: mismos paths, mismos 403 para la misma
  matriz (AC3).

## Riesgos y rollback

- **Lockout por matriz mal aplicada**: mitigado por fail-safe a defaults del
  catálogo (AC5), guarda del último `Super_Administrador` efectivo (AC6) y
  rollback operativo `PERMISSIONS_SOURCE=code` sin redeploy de datos.
- **Deriva código↔BD**: test guardián AC11 compara catálogo vs BD sembrada y
  snapshot de defaults en CI.
- **Regresión silenciosa en un módulo**: migración módulo a módulo con tests
  de integración rol×ruta por módulo (AC2); el snapshot AC3 corre en cada PR.
- **N+1 en runtime**: resolver batch único (roles+permisos del usuario) o
  caché por revisión; PgBouncer transaction mode → nada de estado de sesión.
- **Migración**: expand-only, tablas nuevas sin filas previas exigidas,
  `--create-only` auditado; rollback de código deja tablas inertes.

## Verificación

```bash
cd backend && npm run check && npm run test:unit
cd backend && npm run check:sdk            # tras Fase 4
cd backend && npm run test:api:integration # suite aislada Fastify
cd frontend && npm run check && npm run lint
npm run preflight -- --pr
```

Tests nuevos: snapshot de catálogo (AC1/AC3/AC11), guard factory (AC2),
integración por módulo migrado (AC2/AC10), seed idempotente (AC4), API de
matriz + auditoría (AC6), eventPolicy (AC9), hooks de permisos (AC7).
