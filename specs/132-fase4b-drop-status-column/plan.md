# Plan 132: Fase4b Drop Status Column

Spec: `./spec.md`. Constitución: `../constitution.md`. Dirección: ADR-0038, specs 129–131.

## Estrategia

1. **Dominio**: `deriveLegacyStatus(record)` + ajuste de `isAbsentLikeRecord`
   (filas `SIN REGISTRO` sin status). Tests primero.
2. **Adaptador en `db.ts`**: `stripLegacyStatus(args)` para operaciones de
   escritura de `TimeRecord` en ambos clientes (default auditado y
   `prismaDirect`): si `data.status` es string, lo elimina y rellena
   `phase/absenceKind/reviewReason` con `dayFieldsForStatus` sin pisar valores
   ya presentes. Cubre create/update/upsert/updateMany/createMany (data simple
   o arreglo). Marcado como puente Fase 4b→4c.
3. **Escritores `src`**: quitar `status:` de los data de PunchService (3 sitios),
   autoCloseService (2), LeaveService (2), TimeRecordService (`saveRecord`
   upsert y las 15 ramas de `resolve-anomaly`, usando el mapa
   resolución→statusLegacy para derivar campos y `resolved_*`), CorrectionService
   (el heal deja de setear `patch.status`), Phase2Service (pushes sin status +
   campos en el push).
4. **Lectores `src`**: PunchService (queries today/past por ejes, checks
   `Ausente`/`Completado` vía helpers), `listRecords` (traducción
   `status→where` y `showAnomalies` por ejes), `enrichRecord` (status computado),
   `KpiReportService` (open check y Ausente por helpers; `enrichRecord` del KPI
   agrega status derivado), `KpiStatsService` (`isLeaveStatus` sobre registro),
   `closureValidationService` (query por `phase`, status derivado en el item),
   exports (anomalías por fase, `deriveLegacyStatus` en stream export),
   `VirtualTimeRecord` y `AnomalyRecord` sin `status` de Prisma.
5. **Integridad**: `CanonicalRecord` sin `status` de Prisma (opcional propio);
   payload con `record.status ?? deriveLegacyStatus(record)`; selects del verify
   sin `status` (agrega `phase/absenceKind`).
6. **Schema + migración**: quitar `status` de `TimeRecord`; migración manual:
   barrido backfill final → `DROP MATERIALIZED VIEW monthly_employee_kpis` →
   recrear con CTE que deriva `status` por CASE (mismos nombres de columna e
   índice único) → `DROP COLUMN status`. Aplicar en DB dev y regenerar cliente.
7. **Verificación**: `check`, lint, unit, integración aislada completa (crea la
   DB solo con migraciones: detecta dependencias de vista y fixtures),
   `preflight`, barrido `grep` de `.status` sobre TimeRecord en `src`.

## Archivos a tocar

| Archivo                                                                                 | Cambio                                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `backend/src/domain/dayState.ts`                                                        | `deriveLegacyStatus`, ajuste `isAbsentLikeRecord` |
| `backend/src/services/db.ts`                                                            | Adaptador legacy en writes de TimeRecord          |
| `backend/src/services/PunchService.ts`                                                  | Sin `status` en writes/queries                    |
| `backend/src/services/TimeRecordService.ts`                                             | Sin `status`; filtro traducido; status computado  |
| `backend/src/services/autoCloseService.ts`                                              | Sin `status` en writes/queries                    |
| `backend/src/services/LeaveService.ts`                                                  | Sin `status` en materialización                   |
| `backend/src/services/CorrectionService.ts`                                             | Heal por ejes                                     |
| `backend/src/services/closureValidationService.ts`                                      | Query por fase + status derivado                  |
| `backend/src/services/export/ExportService.ts` + `StreamExportService.ts`               | Anomalías/filas por ejes                          |
| `backend/src/services/kpi/KpiReportService.ts` + `KpiFormattingService.ts` + `types.ts` | Helpers por ejes; virtual sin status Prisma       |
| `backend/src/services/kpi/KpiStatsService.ts`                                           | `isLeave` por registro                            |
| `backend/src/services/timeRecordIntegrityService.ts`                                    | Payload con status derivado                       |
| `backend/src/services/seeder/Phase2Service.ts`                                          | Pushes sin status                                 |
| `backend/prisma/schema.prisma` + migración nueva                                        | Drop columna + vista recreada                     |

## Contratos afectados

Ninguno en HTTP: `status` sigue en respuestas (computado) y el filtro `?status=`
se mantiene traducido. OpenAPI sin cambios ⇒ sin regeneración de SDK.

## Riesgos y rollback

- **Vista dependiente**: si el drop de la columna corre antes de recrear la
  vista, la migración falla (seguro, no silencioso). Orden explícito en el SQL.
- **Hash histórico**: filas cuyo `status` guardado no coincida con el derivado
  (caso `SinMarcajeTurnoAsignado` persistido) verificarán rotas tras el drop;
  aceptado y acotado (ver spec). El resto reproduce el string exacto.
- **Adaptador**: si un write trae `status` y ejes a la vez, ganan los ejes
  explícitos; el adaptador nunca sobrescribe `phase` presente.
- Rollback de código: la columna ya no existe; revertir exige migración inversa
  que restaure `status` con DEFAULT y backfill inverso desde ejes. Por eso el
  drop se valida primero en la suite aislada (DB desechable) y en dev local.

## Verificación

```bash
cd backend && npm run check && npm run lint && npm run test:unit
cd backend && npm run test:api:integration
npm run preflight
grep -rn "\.status" backend/src/services/TimeRecordService.ts # solo computado/API
```
