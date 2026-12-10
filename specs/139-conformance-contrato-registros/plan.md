# Plan 139: Conformance Contrato Registros

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Schema** (`time-correction.schemas.ts`): agregar a
   `AttendanceRecordResponseSchema` los campos públicos faltantes
   (`createdAt`/`updatedAt` string, `deletedAt` string nullable,
   lat/long entrada/salida number nullable), todos opcionales.
2. **Strip de integridad** (`TimeRecordService.ts`): helper privado
   `stripIntegrityFields(row)` (copia + `delete` de `integrityHash`,
   `integrityPrevHash`, `integrityAlgo`, `integrityVersion`,
   `integrityCheckedAt`, patrón delete ya usado en el repo por lint
   no-unused-vars). Aplicar en `enrichRecord` (sobre `rec` antes del spread)
   y en el `return saved` de `saveRecord`.
3. **Sincronizar contrato**: `sync.cjs` (swagger + SDK + hash guard) y
   regenerar snapshots `api-contract` / `swagger.snapshot`.
4. **Test de conformancia** (`fastify-integration/records.test.ts`): leer
   `docs/swagger.json`, construir los sets de claves declaradas
   (`AttendanceRecordResponse`, envelope lista, `PunchResponse`) y asertar
   subconjunto en: body de save (test existente de creación), ítem y
   envelope de lista, `exit.body.record` del flujo punch existente y body de
   resolve-anomaly del test existente. Asertar además que ningún campo
   `integrity*` está declarado ni presente.
5. Puertas backend + frontend (SDK regen) + raíz.

## Archivos a tocar

| Archivo                                                               | Cambio                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `backend/src/models/schemas/time-correction.schemas.ts`               | 7 campos públicos en `AttendanceRecordResponseSchema`              |
| `backend/src/services/TimeRecordService.ts`                           | `stripIntegrityFields` en `enrichRecord` y retorno de `saveRecord` |
| `backend/docs/swagger.json`                                           | Regenerado                                                         |
| `frontend/src/types/api-schema.ts`                                    | Regenerado                                                         |
| `backend/tests/__snapshots__/api-contract.test.ts.snap`               | Snapshot regenerado                                                |
| `backend/tests/__snapshots__/swagger.snapshot.generated.test.ts.snap` | Snapshot regenerado                                                |
| `backend/tests/fastify-integration/records.test.ts`                   | Assertions de conformancia                                         |
| `specs/139-conformance-contrato-registros/*`                          | Spec, plan y tareas                                                |

## Contratos afectados

`AttendanceRecordResponse` suma 7 propiedades opcionales y deja de emitir 5
campos internos `integrity*` en runtime (verificable: sin consumers en el
repo). El endpoint de verificación de integridad no cambia.

## Riesgos y rollback

- Un consumer fuera del repo que leyera `integrityHash` desde la lista
  perdería el campo (sigue disponible el endpoint dedicado de verify).
- Detalle de auditoría (`oldValue`/`newValue` enriquecidos) también deja de
  incluir los campos de integridad; la traza de auditoría no los consume.
- Rollback: revertir el commit.

## Verificación

```bash
# raíz
node .agents/skills/api-contracts-sync/scripts/sync.cjs
# backend/
npm run check && npm run check:sdk && npm run test:unit && npm run test:schemas-refactor && npm run test:api:integration
# frontend/
npm run check && npm run validate:ci:coverage
# raíz/
npm run lint:budget && npm run spec:check && npm run docs:check && npm run preflight
```
