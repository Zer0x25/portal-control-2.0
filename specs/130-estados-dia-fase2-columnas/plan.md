# Plan 130: Estados Dia Fase2 Columnas

Spec: `./spec.md`. Constitución: `../constitution.md`. Dirección: ADR-0038, spec 129.

## Estrategia

1. **Schema + migración**: enums `DayPhase`, `AbsenceKind` (labels BD canónicos con
   espacios vía `@map`), `ReviewReason`; columnas nullables `phase`,
   `absenceKind`, `reviewReason`, `resolvedBy`, `resolvedAt`, `resolution` en
   `TimeRecord`; índice `(phase, resolvedAt)` para la cola de revisión. Migración
   SQL manual auditada (precedente: `20260226102000_normalize_time_record_statuses`):
   `CREATE TYPE`, `ADD COLUMN` nullable, backfill `CASE` desde `status` (con alias
   legacy) y desde `justification::jsonb` (`reason`, `resolution`,
   `metadata.resolvedBy/resolvedAt` con guarda de formato), `CREATE INDEX`.
   Regenerar cliente Prisma.
2. **Dominio**: extender `dayState.ts` — `DayRecordLike` acepta columnas;
   `derivePhase`/`deriveAbsenceKind`/`deriveClockingStatus`/
   `deriveAttendanceStatus`/`normalizeStateFromTimeRecordStatus` prefieren
   columnas y caen a `status`; nuevos `dayFieldsForStatus` (objeto listo para
   writes Prisma, con `absenceKind` en forma de miembro de enum) y
   `reviewReasonFromJustification`. Tests primero.
3. **Dual-write** en los 6 archivos escritores identificados por grep de
   `timeRecord.(create|update|upsert|createMany|updateMany)`: PunchService (3
   sitios), TimeRecordService (`saveRecord`, `resolve-anomaly` ×3), LeaveService
   (create + updateMany de materialización), autoCloseService (2),
   CorrectionService (patch con status), Phase2Service (`createMany` mapeado).
   No se toca `timeRecordIntegrityService` (solo sella hashes) ni updates de
   soft-delete.
4. **Lecturas**: `closureValidationService` usa columnas de resolución
   (`resolvedAt`/`resolution`) con fallback JSON legacy; `dailyAttendance`
   selecciona `phase/absenceKind` y usa `isAbsentLikeRecord`. Resto de lectores
   queda cubierto por la precedencia interna de `dayState`.
5. **Verificación**: `prisma validate/format`, `db:generate`, `check`, lint,
   unit, integración aislada completa, `preflight`.

## Archivos a tocar

| Archivo                                                                        | Cambio                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------ |
| `backend/prisma/schema.prisma`                                                 | 3 enums + 6 columnas + índice en `TimeRecord`    |
| `backend/prisma/migrations/20261210120000_add_day_state_columns/migration.sql` | Nueva: DDL + backfill                            |
| `backend/src/domain/dayState.ts`                                               | Precedencia de columnas + helpers de escritura   |
| `backend/tests/unit/dayState.test.ts`                                          | Tests de precedencia y helpers                   |
| `backend/src/services/PunchService.ts`                                         | Dual-write create/update/auto-cierre             |
| `backend/src/services/TimeRecordService.ts`                                    | Dual-write upsert + resolve-anomaly (+resolved*) |
| `backend/src/services/autoCloseService.ts`                                     | Dual-write cierre y ausencia                     |
| `backend/src/services/LeaveService.ts`                                         | Dual-write materialización                       |
| `backend/src/services/CorrectionService.ts`                                    | Dual-write auto-heal                             |
| `backend/src/services/seeder/Phase2Service.ts`                                 | Dual-write createMany                            |
| `backend/src/services/closureValidationService.ts`                             | Resuelta por columnas (fallback JSON)            |
| `backend/src/generated/prisma/*`                                               | Regenerado por `db:generate`                     |

## Contratos afectados

Sin cambios HTTP: las columnas nuevas no se exponen en schemas de respuesta en
esta fase (el `...rec` de `enrichRecord` puede incluirlas y el serializer las
omite). `status` sigue siendo la columna escrita y leída por la API.

## Riesgos y rollback

- **Backfill JSON**: `justification::jsonb` puede fallar ante filas no-JSON;
  la migración guarda con `LIKE '{%'` y valida formato de fecha por regex antes
  del cast. Verificada aplicando contra BD efímera de la suite aislada.
- **Escritor omitido**: una fila sin columnas se deriva por fallback de `status`;
  el riesgo es solo de completitud del backfill progresivo, no de lectura.
- Rollback: revertir el código; las columnas son aditivas y nullables (quedan
  inertes si se revierte el dual-write). Nunca dropear en esta misma fase.

## Verificación

```bash
cd backend && npx prisma validate && npm run db:generate
cd backend && npm run check && npm run lint && npm run test:unit
cd backend && npm run test:api:integration
npm run preflight
```
