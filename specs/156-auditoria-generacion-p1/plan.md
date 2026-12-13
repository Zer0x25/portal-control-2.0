# Plan 156: Auditoría P1

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Denegaciones + exportaciones (AC2, AC3):** `guard.ts` registra
   `PERMISSION_DENIED` vía `auditService.log` antes de lanzar el 403, en los
   tres caminos (requirePermission, requireAnyPermission, MFA). La
   composición `services/auditFlows.ts` envuelve `exportJson`/`exportStream`
   con `AUDIT_EXPORT` (actor desde el ALS de request).
2. **Socket selectivo (AC4):** `projectRealtimeEvent` para
   `auditLog:created` agrega `category` si el payload la trae (whitelist,
   sin filtrar el resto). Frontend: `handleAuditLogCreated(payload)`
   invalida indicadores solo si `category==='CTRL_HOURS'` o ausente.
3. **Allowlist (AC1):** en `db.ts`, nueva constante exportada
   `auditAutoModels`; la emisión automática exige `modelo ∈ auditAutoModels
&& ∉ auditIgnoredModels`. La ejecución transaccional envuelta no cambia
   (sigue habiendo `set_config` para triggers en los 3 modelos con trigger).
4. **Verificación (AC5):** suites unitarias, `check`, integración
   `test:api:integration`, rebuild staging y script con asserts: usuario
   temporal sin permiso → 403 + fila `PERMISSION_DENIED`; exportación admin →
   fila `AUDIT_EXPORT`; alta/baja de usuario sigue manual-only.

## Inventario modelo → decisión (evidencia: writers en `backend/src` + filas auto en staging/local)

| Modelo                                                                       | Writers destacados                                                        | Audit manual                     | Decisión                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------- | ----------------------------- |
| User                                                                         | flows (skip), auth/forceReset (tx directa)                                | Sí, universal                    | Fuera                         |
| Holiday                                                                      | HolidayService (skip)                                                     | Sí                               | Fuera                         |
| QuickNote / ScheduledReport                                                  | `mutate(tx)` en servicios                                                 | Sí                               | Fuera                         |
| Account / TwoFactor / SystemLock / KpiSourceRevision                         | sin writers en src                                                        | —                                | Fuera                         |
| Verification                                                                 | tx en auth; deletes en rotación (skip)                                    | Sí (eventos auth)                | Fuera                         |
| Permission / Role / RolePermission / UserRoleAssignment / PermissionRevision | seedCatalog, matriz RBAC                                                  | Sí (`PERMISSION_MATRIX_UPDATED`) | Fuera                         |
| TimeRecord                                                                   | punch/autoClose/integrity (tx o skip)                                     | Sí + integridad                  | **Dentro**                    |
| Employee                                                                     | flows (skip + tx)                                                         | Sí                               | **Dentro** (red de seguridad) |
| ShiftPattern                                                                 | `shiftService` por cliente extendido; `logShiftPatternChange` sin callers | **No**                           | **Dentro**                    |
| AssignedShift                                                                | shiftService/MonthlyShiftService                                          | Parcial                          | **Dentro**                    |
| CorrectionRequest                                                            | CorrectionService (tx)                                                    | Sí                               | **Dentro** (red de seguridad) |
| LeaveRecord                                                                  | LeaveService                                                              | Parcial                          | **Dentro**                    |
| ShiftReport / MeterReading                                                   | servicios (tx)                                                            | Sí                               | **Dentro** (red de seguridad) |

## Archivos a tocar

| Archivo                                                   | Cambio                                                                      |
| --------------------------------------------------------- | --------------------------------------------------------------------------- |
| `backend/src/services/db.ts`                              | `auditAutoModels` + gate de emisión                                         |
| `backend/src/platform/fastify/permissions/guard.ts`       | Audit de denegación (3 caminos)                                             |
| `backend/src/services/auditFlows.ts`                      | Envoltorios de exportación con `AUDIT_EXPORT`                               |
| `backend/src/modules/realtime/application/eventPolicy.ts` | Proyección con `category`                                                   |
| `frontend/src/hooks/useSocketEvents.ts`                   | Invalidación selectiva de indicadores                                       |
| Tests                                                     | `dbConnectionPool`, `permissionsGuard`, `realtimePolicy`, `useSocketEvents` |

## Contratos afectados

Sin cambios de rutas/shapes. El frame de socket `auditLog:created` suma el
campo opcional `category` en payload `{changed:true}` (solo visores).

## Riesgos y rollback

- Denegaciones: volumen si un cliente sondea endpoints sin permiso (aceptado:
  es señal de seguridad; la retención `SECURITY` es 3 meses).
- Allowlist: un writer extendido futuro sobre modelo fuera de la lista sin
  audit manual quedaría sin fila automática — mitigación: la lista es
  explícita y el inventario de esta spec es la referencia de revisión.
- Rollback por revert de cada commit; sin migraciones en esta spec.

## Verificación

- `cd backend && npm run check && npx vitest run tests/unit tests/*.test.ts`
- `cd backend && npm run test:api:integration`
- `cd frontend && npm run check` + tests del hook de sockets
- Rebuild staging + script de verificación AC5 con asserts.
