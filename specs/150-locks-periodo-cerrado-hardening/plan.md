# Plan 150: Locks Periodo Cerrado Hardening

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. `resolveAnomaly` y `saveRecord`: mismo patrón que `CorrectionService` — dentro de
   la tx directa, advisory contable primero, lock de empleado después, re-chequeo
   `isRecordLocked(date, tx)` antes de mutar. En `resolveAnomaly` la fecha se relee
   dentro de la tx para el caso real; en `saveRecord` se usa `data.date`.
2. `autoCloseService.processAutoClosures`: computar el corte efectivo una vez
   (config + `getRollingAccountingCutoffChile`), saltear candidatas `<=` corte, y
   aplicar `autoCloseThresholdHours` con horas de pauta desde
   `schedulingService.getCalendarMatrix` batch sobre el rango de candidatas vencidas
   a las 14 h. `getAutoCloseDiagnosis` usa el mismo corte/umbral y expone `locked`.
   En `PunchService.autoCloseIfDue`: si la jornada destino está bloqueada, retornar
   `true` (descartarla) sin mutarla.
3. `ConfigService.get('accounting_lock_date')`: retornar el máximo entre lo guardado
   y el corte rolling. `Phase1Service` siembra el lock inicial en el corte rolling.
4. `ClosureValidationService`: candidato y período de detección con fecha de Chile;
   `auditClosureHealth` intenta el cierre todos los días; la validación previa del
   cierre automático se corre antes de abrir la tx (solo etiqueta de auditoría).
5. `ConfigService.replace`: guard anti-retroceso contra el valor previo leído en la
   tx (nuevo `<` previo, o limpieza con previo presente → 400 `LOCK_DATE_BACKWARD`).
6. `CorrectionService.list`: batch de fechas de jornada de la página + corte efectivo
   una vez → `timeRecordDate`, `isRecordLocked` por fila. Frontend: tipos opcionales,
   botón Aprobar deshabilitado con leyenda en período cerrado.
7. Docs y verificación completa (preflight).

## Archivos a tocar

| Archivo                                                                  | Cambio                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `backend/src/services/TimeRecordService.ts`                              | Lock contable + re-chequeo en `saveRecord` y `resolveAnomaly`   |
| `backend/src/modules/records/application/flows.ts`                       | Mapeo `RECORD_LOCKED` → 403 en resolve                          |
| `backend/src/services/autoCloseService.ts`                               | Corte efectivo + umbral por pauta batch en cron/diagnóstico     |
| `backend/src/services/PunchService.ts`                                   | `autoCloseIfDue` no muta jornadas bloqueadas                    |
| `backend/src/services/ConfigService.ts`                                  | `get` retorna corte efectivo; guard anti-retroceso en `replace` |
| `backend/src/services/seeder/Phase1Service.ts`                           | Lock inicial = corte rolling                                    |
| `backend/src/services/closureValidationService.ts`                       | Chile, cierre diario, validación fuera de la tx                 |
| `backend/src/services/CorrectionService.ts`                              | Anotación `timeRecordDate`/`isRecordLocked` en listado          |
| `frontend/src/types/time.ts` (+ schema)                                  | Campos opcionales en `CorrectionRequest`                        |
| `frontend/src/features/supervisor-dashboard/components/RequestsTab*.tsx` | Aprobar deshabilitado si bloqueada                              |
| Tests/docs                                                               | Integración records/dataConfigs/leavesCorrections, flows docs   |

## Contratos afectados

- `GET /api/configs/accounting_lock_date`: retorna el corte efectivo (semántica nueva,
  mismo tipo string `YYYY-MM-DD`).
- `POST /api/configs/accounting_lock_date`: retroceso/limpieza ahora 400.
- `GET /api/corrections`: campos aditivos por fila.
- `POST /api/records/:id/resolve-anomaly` y `POST /api/records`: 403 en período cerrado
  (antes resolve permitía; save ya lo hacía en el pre-chequeo).
- Sin migración de Prisma. OpenAPI: campos aditivos en esquemas existentes si están
  modelados; correr sync de SDK si el checker lo exige.

## Riesgos y rollback

- Orden de locks distinto en algún camino puede deadlockear: se unifica
  contable→empleado→fila en todos los escritores tocados (correcciones/bulk ya lo usan).
- El umbral por pauta en cron agrega una lectura de matriz por corrida de 5 min con
  candidatas; acotado a las vencidas a 14 h y a sus empleados/fechas.
- Rollback por servicio; los guards solo cierran escrituras, no alteran datos.

## Verificación

```bash
cd backend
npm run check && npm run lint
npm run test:api:integration -- tests/fastify-integration/records.test.ts tests/fastify-integration/dataConfigs.test.ts tests/fastify-integration/leavesCorrections.test.ts
cd ../frontend && npm run check && npm run lint
npm run spec:check && npm run docs:check && npm run preflight
```
