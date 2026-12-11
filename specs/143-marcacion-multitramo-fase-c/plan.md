# Plan 143: Marcación sin fricción (Fase C — multi-tramo por día)

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Ejes agregados (dominio)**: `aggregateDayAxes(rows)` en `dayState.ts`:
   con punches manda la fase prioritaria (Laborando > AnomaliaManual >
   Completado) y kind null; sin punches, kind de la primera fila de ausencia.
2. **Snapshot mensual (`KpiStatsService.calculateRangeMetrics`)**: agregar
   `recordsForDay` — worked por suma de `KpiEngine` por tramo con ajuste de
   neutralizaciones (presunto de pauta solo si es el único tramo trabajado),
   pauta una vez desde la fila snapshot, overtime por día (regla ≥11h
   intacta), atraso por primera entrada, colación sumada, leave solo sin
   punches, ejes desde `aggregateDayAxes`. `CACHE_VERSION` 4→5.
3. **`dailyAttendance`**: candidato a atraso = primera entrada por
   empleado/día (mínimo por timestamp), evaluado una vez por empleado.
4. **Matview**: migración que recrea `monthly_employee_kpis` con CTE
   `row_stats` → `daily_stats` (SUM worked, MAX scheduled, status por
   prioridad BOOL_OR, ausencia por día).
5. **Frontend**: `findOpenRecord` en `recordState.ts` (espeja la selección
   backend) usado por `hasOpenRecord` del portal sobre el último registro +
   `enrichedRecords`.

## Archivos a tocar

| Archivo                                                                             | Cambio                          |
| ----------------------------------------------------------------------------------- | ------------------------------- |
| `backend/src/domain/dayState.ts`                                                    | `aggregateDayAxes`              |
| `backend/src/services/kpi/KpiStatsService.ts`                                       | Agregación por día del snapshot |
| `backend/src/services/kpi/monthlyBreakdown.ts`                                      | `CACHE_VERSION` 5               |
| `backend/src/services/TimeRecordService.ts`                                         | Atraso por primera entrada      |
| `backend/prisma/migrations/20261211120000_kpi_matview_dia_multitramo/migration.sql` | Matview por día                 |
| `backend/tests/unit/dayState.test.ts`                                               | Casos de `aggregateDayAxes`     |
| `backend/tests/unit/monthlyBreakdown.test.ts`                                       | Rechazo de snapshot v4          |
| `backend/tests/integration/punch-friction-c.test.ts`                                | Snapshot/daily/matview          |
| `frontend/src/utils/recordState.ts`                                                 | `findOpenRecord`                |
| `frontend/src/features/worker-portal/hooks/useWorkerPortalData.ts`                  | Búsqueda en `enrichedRecords`   |

## Contratos afectados

Ninguno en HTTP. El payload cacheado del snapshot pasa a versión 5 (las
entradas v4 se ignoran y se recalculan). Migración Prisma nueva solo para la
matview.

## Riesgos y rollback

- Las neutralizaciones por fila (`ADM_ACK`, anomalía sin salida) cambian de
  significado con varios tramos: regla explícita "presunto solo si es el
  único tramo trabajado" para no duplicar la pauta.
- La matview nueva debe refrescar sin error sobre datos existentes con
  `SIN REGISTRO` y fechas legacy: se conserva el CASE por fila actual y solo
  cambia la agregación.
- Rollback: revertir commits + migración que recrea la definición anterior
  de la matview; el snapshot v5 simplemente deja de emitirse.

## Verificación

```bash
cd backend && npx vitest run tests/unit/dayState.test.ts tests/unit/monthlyBreakdown.test.ts
cd backend && npm run test:integration && npm run test:api:integration && npm run validate:ci
cd backend && npx prisma migrate deploy   # DB de test y dev
cd frontend && npm run check && npm run lint && npx vitest run src/utils/calculations.test.ts
npm run spec:check && npm run docs:check && npm run preflight
```
