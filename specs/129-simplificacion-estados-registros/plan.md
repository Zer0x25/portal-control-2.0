# Plan 129: Simplificacion Estados Registros

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Fase 0 — Contrato único**: `TimeRecordStatusSchema` backend gana
   `Licencia Médica` (11 valores); `TimeRecordWriteSchema.status` deja de ser
   `z.string()`; `CorrectionRequestRecordSchema.status` pasa a enum. Regenerar
   swagger + SDK con el runbook `api-contracts-sync`. Frontend: alinear
   `DailyTimeRecordSchema` (fuera `Permiso`, entra `Licencia Médica`),
   `EmployeeSchema.status` a `Activo/Archivado`, y `UserSchema.role` sin `Archivado`.
2. **Fase 1 — Derivación única**: crear `backend/src/domain/dayState.ts` (puro, sin
   Prisma): normalización legacy, vocabulario canónico, `derivePhase`,
   `deriveAbsenceKind`, predicados y `deriveClockingStatus`/
   `deriveAttendanceStatus`/`normalizeStateFromTimeRecordStatus`. Tests primero.
3. **Reemplazo de consumidores**: `TimeRecordService` (attendance maps +
   `ABSENT_LIKE_STATUSES`), `KpiStatsService`, `KpiAggregationService`,
   `autoCloseService` (queries `notIn` → `in [Laborando, Colacion]` vía constante
   del dominio), `PunchService` (`LEAVE_DAY_STATUSES`), `ExportService`
   (sin `CierreAutomatico`), `closureValidationService`/`CorrectionService`
   (comparaciones contra el vocabulario normalizado vía helper).
4. **Verificación**: `check:sdk`, checks de tipos, tests unitarios y de integración
   afectados en backend/frontend, `lint:budget`, `docs:check`, `spec:check`.

Fases 2–4 (columnas `phase/absenceKind/reviewReason`, enum Prisma, snapshot de
cierre, reducción de `ClockingStatus`) quedan fuera: requieren migración con
salvaguarda Prisma y spec propia.

## Archivos a tocar

| Archivo                                                 | Cambio                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------- |
| `backend/src/models/schemas/time-correction.schemas.ts` | Enum 11 valores; write status tipado; correction status enum      |
| `backend/docs/swagger.json`                             | Regenerado (`docs:generate`)                                      |
| `frontend/src/types/api-schema.ts`                      | Regenerado (`sdk:generate`)                                       |
| `backend/src/domain/dayState.ts`                        | Nuevo: derivación única + predicados                              |
| `backend/tests/unit/dayState.test.ts`                   | Nuevo: tests del módulo (AC2–AC4)                                 |
| `backend/src/services/TimeRecordService.ts`             | Attendance/clocking vía dominio; `ABSENT_LIKE` vía predicado      |
| `backend/src/services/kpi/KpiFormattingService.ts`      | `getEmployeeClockingStatus` delega al dominio                     |
| `backend/src/services/kpi/KpiStatsService.ts`           | `STATUS_AS_STATE`/normalización vía dominio                       |
| `backend/src/services/kpi/KpiAggregationService.ts`     | `Permiso` vía predicado normalizado                               |
| `backend/src/services/autoCloseService.ts`              | Queries de abiertos vía constante de dominio                      |
| `backend/src/services/PunchService.ts`                  | `LEAVE_DAY_STATUSES` vía `isAbsenceKindStatus`                    |
| `backend/src/services/export/ExportService.ts`          | Fuera filtro `CierreAutomatico`                                   |
| `frontend/src/types/schemas.ts`                         | `DailyTimeRecordSchema`, `EmployeeSchema`, `UserSchema` alineados |

## Contratos afectados

`TimeRecordStatus` (agrega `Licencia Médica`), `UpdateCorrectionStatus` sin cambios,
`CorrectionRequestRecord.status` de `string` a enum, `TimeRecordWrite.status` de
`string` a enum. Rutas sin cambios de path/método. SDK regenerado en el mismo cambio.

## Riesgos y rollback

- **Cache mensual KPI** (`dailyBreakdown` JSON) puede contener statuses legacy
  (`Permiso`): la normalización en el borde los mapea antes de agregar; no se
  reescriben datos históricos en esta fase.
- **Filas persistidas legacy** (si quedara alguna pre-migración 2026-02): la
  normalización cubre `CierreAutomatico/CerradoBySystem/Completo/Cerrado/Abierto`.
- Rollback: revertir el commit; no hay cambios de DB.

## Verificación

```bash
cd backend && npm run check:sdk
cd backend && npm run check && npm run lint
cd frontend && npm run check && npm run lint
npm run lint:budget && npm run docs:check && npm run spec:check
# tests puntuales backend (dayState, kpi, punch, records) vía vitest
```
