# Plan 131: Fase4 Estados Clocking Archivado

Spec: `./spec.md`. Constitución: `../constitution.md`. Dirección: ADR-0038, specs 129–130.

## Estrategia

1. **Clocking 9→7 (backend)**: `ClockingStatusSchema` y `dayState.ClockingStatus`
   con los 7 valores; `deriveClockingStatus` deja de emitir post-colación y usa
   `sin_turno` como fallback; renombra anomalía a `anomalia`. `KpiReportService`
   actualiza presentes, override `fuera→sin_turno` y detección de anomalía.
   Tests de `dayState` actualizados primero (rojo→verde).
2. **Clocking (frontend)**: `types/ui.ts`, `CLOCKING_STATUS_CONFIG`,
   `getEmployeeClockingStatus` y consumidores (kiosco, dashboard/supervisor,
   portal trabajador, panel de marcaje, modal de acciones). Tests afectados.
   Regenerar swagger + SDK (`api-contracts-sync`) tras el cambio de enum.
3. **Archivado (DB)**: `User.isArchived/archivedAt`; quitar `Archivado` del enum
   `UserRole`. Migración manual auditada: columnas + backfill + recreación del
   enum (`UserRole_new` sin Archivado, cast con CASE a `Usuario`, drop/rename,
   default restaurado). `prisma migrate dev --create-only` como base si genera
   borrador; aplicar en DB dev y regenerar cliente.
4. **Archivado (backend)**: schemas (`UpdateUser.isArchived`, `User` sin
   `Archivado` + `isArchived/archivedAt`), DTOs de `modules/users` (shim
   `role=Archivado → isArchived` en update y en filtro de lista),
   `publicUserSelect`/`toPublicUser`, `UserService` (revocar sesiones al
   archivar vía update; `archivedAt` en transición), `EmployeeService`
   (archivar conserva rol; desarchivar solo limpia el flag y resetea credenciales
   como hoy), guards en `AuthService` (login/MFA), `modules/auth/authenticate`
   (ambas rutas de sesión), `socketAuthentication` (selects + chequeo) y
   `permissions/resolver` (`effectivePermissions`/`resolve` devuelven `[]` si
   `isArchived`).
5. **Archivado (frontend)**: `UserRole` sin `Archivado` en tipos, schemas zod,
   formularios, `ROLE_HIERARCHY`, `RoleBadge` (badge por `isArchived`), tests.
6. **Snapshot**: `DailyMetric.phase/absenceKind` poblados desde `dayState` en
   `calculateRangeMetrics`; `CACHE_VERSION` 3→4 en `monthlyBreakdown` con
   validación tolerante (undefined/null/string); conteos de mes bloqueado en
   `calculatePeriodStats` usando `absenceKind` con fallback a `status`.
7. **Verificación**: `check:sdk`, checks de tipos, lint budget, unit backend,
   integración aislada backend, jsdom frontend, `preflight`, y barrido final sin
   referencias a los valores clocking eliminados ni a `role Archivado` en src.

## Archivos a tocar

| Archivo                                                                                      | Cambio                                                 |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `backend/src/domain/dayState.ts`                                                             | Nuevo vocabulario clocking (7)                         |
| `backend/src/models/schemas/time-correction.schemas.ts`                                      | `ClockingStatusSchema` (7)                             |
| `backend/src/services/kpi/KpiReportService.ts`                                               | Consume vocabulario nuevo                              |
| `backend/src/services/kpi/types.ts` + `monthlyBreakdown.ts` + `KpiStatsService.ts`           | Snapshot phase/absenceKind, versión 4                  |
| `backend/prisma/schema.prisma` + migración nueva                                             | `isArchived/archivedAt`, enum `UserRole` sin Archivado |
| `backend/src/models/schemas/auth-user.schemas.ts`                                            | `isArchived` en update; rol sin Archivado              |
| `backend/src/modules/users/application/{flows,publicUser}.ts`                                | DTO isArchived + shim legacy                           |
| `backend/src/services/{UserService,EmployeeService,AuthService,socketAuthentication}.ts`     | Guards y flujos por `isArchived`                       |
| `backend/src/modules/auth/application/authenticate.ts`                                       | Guard por `isArchived` (ambas rutas)                   |
| `backend/src/platform/fastify/permissions/resolver.ts`                                       | Archivados sin permisos efectivos                      |
| `frontend/src/types/{ui,user,schemas}.ts`, `frontend/src/schemas/forms/user.ts`              | Tipos y formularios                                    |
| `frontend/src/utils/{mappings,calculations}.ts`                                              | Config y derivación clocking                           |
| `frontend/src/features/{kiosk,supervisor-dashboard,dashboard,worker-portal,time-control}/**` | Consumidores clocking                                  |
| `frontend/src/components/ui/RoleBadge.tsx`                                                   | Badge archivado por flag                               |

## Contratos afectados

`ClockingStatus` (OpenAPI): −`fuera`, −`no_programado`, −`en_jornada_post_colacion`,
−`jornada_terminada_anomalia`; +`sin_turno`, +`anomalia`. `User.role`: −`Archivado`;
`User`/`UpdateUser`: +`isArchived` (+`archivedAt` en respuesta). SDK regenerado.

## Riesgos y rollback

- **Enum `UserRole`**: la recreación exige que ninguna fila conserve
  `Archivado` al convertir; el backfill corre antes del cast en la misma
  migración. Rollback de código deja columnas inertes (el enum viejo no se
  restaura: revertir exige migración inversa — por eso se verifica primero en
  integración aislada).
- **Kiosco**: los grupos de botones usan listas de clocking; un valor no migrado
  deja botones deshabilitados. Cobertura: tests de `useKioskData` + barrido grep.
- **Permisos**: un usuario archivado con sesiones vivas conserva token hasta
  revalidación; el guard vive en `authenticate` y en el resolver, y archivar
  revoca sesiones activas como hoy.

## Verificación

```bash
cd backend && npm run check:sdk && npm run check && npm run lint
cd backend && npm run test:unit && npm run test:api:integration
cd frontend && npm run check && npm run lint && npm run test:jsdom
npm run preflight
```
