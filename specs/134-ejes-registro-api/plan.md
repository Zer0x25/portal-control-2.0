# Plan 134: Ejes Registro API

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. Extender `time-correction.schemas.ts`: enums Zod `DayPhaseSchema`,
   `AbsenceKindSchema` (DbValues) y `ReviewReasonSchema` con `.openapi(...)`,
   junto a `TimeRecordStatusSchema`/`ClockingStatusSchema`; agregar los seis
   campos a `AttendanceRecordResponseSchema` (todos `.nullable().optional()`).
   Sin tocar rutas (sin response schemas en Fastify: la declaración OpenAPI
   usa estos componentes Zod vía operaciones existentes).
2. Auditoría de retornos runtime (sin cambio de código salvo hallazgo):
   lista y punch retornan `enrichRecord` (spread de fila + status computado);
   save retorna la fila cruda guardada; resolve-anomaly retorna la fila
   actualizada. Todos incluyen los ejes; bulk retorna solo `{success,count}`.
3. Sincronizar contrato con el runbook `api-contracts-sync`:
   `node .agents/skills/api-contracts-sync/scripts/sync.cjs`
   (regenera `swagger.json` + SDK y verifica hash guard) y regenerar los
   snapshots backend (`test:schemas-refactor` con `-u` acotado a los dos
   archivos de snapshot de contrato si el harness lo requiere).
4. Frontend: agregar tipos `DayPhase`/`AbsenceKind`/`ReviewReason` y campos
   opcionales a `DailyTimeRecord` en `types/time.ts`, alineados con el SDK.
   Verificar `catalog:manifest:check` (tipos puros: no debiera cambiar).
5. Tests de integración: extender `records.test.ts` con assertions de ejes en
   lista/save/resolve (valores persistidos y nulls), siguiendo el criterio que
   la spec 132 ya fijó para filas crudas.
6. Puertas completas backend + frontend + raíz (ver §Verificación).

## Archivos a tocar

| Archivo                                                               | Cambio                                                                                          |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `backend/src/models/schemas/time-correction.schemas.ts`               | Enums `DayPhase`/`AbsenceKind`/`ReviewReason` + seis campos en `AttendanceRecordResponseSchema` |
| `backend/docs/swagger.json`                                           | Regenerado (`docs:generate`)                                                                    |
| `frontend/src/types/api-schema.ts`                                    | Regenerado (`sdk:generate`)                                                                     |
| `backend/tests/__snapshots__/api-contract.test.ts.snap`               | Snapshot regenerado                                                                             |
| `backend/tests/__snapshots__/swagger.snapshot.generated.test.ts.snap` | Snapshot regenerado                                                                             |
| `backend/tests/fastify-integration/records.test.ts`                   | Assertions de ejes en respuestas (AC2)                                                          |
| `frontend/src/types/time.ts`                                          | `DayPhase`/`AbsenceKind`/`ReviewReason` + campos en `DailyTimeRecord`                           |
| `docs/adr/0038-simplificacion-estados-registros.md`                   | Nota de cierre spec 134                                                                         |

## Contratos afectados

Aditivo: `AttendanceRecordResponse` (usado por GET/POST `/api/records`,
punch y resolve-anomaly) suma seis propiedades opcionales y tres componentes
enum nuevos. Sin rutas nuevas, sin cambios en requests, sin migraciones.

## Riesgos y rollback

- Drift de snapshots si la regeneración no se hace en el orden del runbook;
  mitigado con `check:sdk` y las suites de contrato.
- Un camino de retorno que no incluya algún eje quedaría cubierto por el
  carácter opcional y detectado por las assertions de integración (AC2).
- Rollback: revertir el commit; el runtime no cambia (los campos ya viajaban).

## Verificación

```bash
# raíz (sync de contrato)
node .agents/skills/api-contracts-sync/scripts/sync.cjs
# backend/
npm run check && npm run check:sdk
npm run test:unit && npm run test:schemas-refactor && npm run test:api:integration
# frontend/
npm run check && npm run validate:ci:coverage
# raíz/
npm run lint:budget && npm run spec:check && npm run docs:check && npm run preflight
```
