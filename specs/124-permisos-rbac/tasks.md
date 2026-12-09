# Tareas 124: Permisos RBAC híbridos

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.
Orden = fases del plan; no avanzar de fase sin tests de la anterior en verde.

## Fase 1 — Catálogo, resolver y guard (sin BD)

- [x] T1: Catálogo tipado de permisos con metadatos y defaults por rol legacy según tabla de equivalencia del plan; + test snapshot rol×permiso (AC1, AC3)
- [x] T2: `PermissionResolver` (interfaz + impl. `code`) y `requirePermission(...)`; `AuthUser.permissions` resuelto en `authenticate`, inyectado en `buildFastifyApp`; + unit del guard 403/pase y del resolver (AC2)
- [x] T3: Test guardián de catálogo: todo permiso usado en rutas existe en el catálogo y todo rol legacy tiene conjunto no vacío salvo `Usuario` mínimo documentado (AC11)

## Fase 2 — Migración de guards a permisos

- [x] T4: Migrar módulos núcleo: records, corrections, employees, shifts, holidays, leaves (AC2, AC3)
- [x] T5: Migrar módulos sensibles: admin, maintenance, users, configs, audit, auth (MFA setup) (AC2, AC3)
- [x] T6: Migrar resto: emailReports, importExport, kpis, meters, notes, shiftReports; residuales `UserService` (regla AD↛SA) y `ConfigService` (`configs.readSensitive`) como servicio+permiso (AC2, AC3)
- [x] T7: `eventPolicy` de realtime derivado del catálogo (audit/supervisión/propio) (AC9)
- [x] T8: Token kiosco acotado a `kiosk.punch`; test 403 en rutas no-kiosco (AC10)
- [x] T9: Eliminar literales de rol de guards migrados; `grep` de control en CI/test (AC11)

## Fase 3 — Persistencia (BD)

- [x] T10: Schema expand-only (`Permission`, `Role`, `RolePermission`, `UserRoleAssignment`, `PermissionRevision`) + migración `--create-only` auditada y aplicada con `DIRECT_URL` (AC4)
- [x] T11: Seed idempotente desde catálogo + backfill `User.role`→asignación; test doble seed sin duplicados (AC4)
- [x] T12: `DbPermissionResolver` con caché por `PermissionRevision` y fallback fail-safe a defaults; switch `PERMISSIONS_SOURCE`; + integración con/set (AC5)

## Fase 4 — API de matriz administrable

- [x] T13: Endpoints `GET /api/admin/permissions/matrix` y `PUT /api/admin/permissions/roles/:roleKey` con Zod, permiso `permissions.manage`, diff auditado y bump transaccional de revisión (AC6)
- [x] T14: Guarda del último `Super_Administrador` efectivo (400) en API y servicio (AC6)
- [x] T15: Operaciones OpenAPI + regenerar `swagger.json`/SDK; `check:sdk` y `routeManifest` actualizados (AC12)

## Fase 5 — Frontend por permisos + UI de matriz

- [x] T16: Consumo de permisos efectivos: `ProtectedRoute`, sidebar, `App.tsx` y hooks dejan de listar roles (AC7)
- [x] T17: Pantalla de matriz rol×permiso en gobernanza (solo `permissions.manage`), con confirmación de diff y story CSF3 (AC6, AC7)

## Fase 6 — Endurecimiento y cierre

- [x] T18: Activar `requiresMfa` en permisos sensibles con criterio de rollback propio (AC8)
- [x] T19: Promover ADR-0036, actualizar flujo de gobernanza y wiki `Autenticacion-y-Seguridad` (AC11)
- [x] T20: `validate:ci` backend+frontend, `test:api:integration`, `preflight -- --pr` (AC12)
