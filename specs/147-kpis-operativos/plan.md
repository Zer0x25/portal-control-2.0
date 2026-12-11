# Plan 147: KPIs operativos

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Instrumentar el rechazo** en `createRecordFlows.punch`: helper que audita `PUNCH_REJECTED` (`CTRL_HOURS`, `WARNING`/`REJECTED`, `details: {reason, employeeId, source, forcedType}`) para el período cerrado (`ACCOUNTING_LOCKED`) y para todo error mapeado del servicio (motivo conocido o `PUNCH_ERROR`). Test unitario en `recordFlows.test.ts`.
2. **Servicio de agregados** `OperationalKpisService`: una query batch de `time_records` del período (con filtros de empleado/área/cargo/tipo sobre las columnas desnormalizadas de la fila) y una de `audit_logs` `PUNCH_REJECTED` entre inicio/fin del día hábil chileno; agresiones en memoria (multi-tramo por empleado/día, abiertas >14 h con ejemplos top, conteos por tipo/motivo/reason).
3. **Endpoint** `POST /api/kpis/operational` dentro del módulo kpis existente (mismo permiso `kpis.read`, mismo body `KpiSummaryRequest`), registrado en `routeContracts` y operations; schema de respuesta en `core.schemas`.
4. **UI**: método en `kpiService` + hook de query; panel `OperationalKpisPanel` montado en `AnalyticsTab` con rangos 7/30 días, tarjetas por indicador y listas cortas por motivo/tipo.
5. **Cierre**: tests focalizados backend/frontend, sync de contrato, snapshot swagger, preflight.

## Archivos a tocar

| Archivo                                                                                   | Cambio                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `backend/src/modules/records/application/flows.ts` + `contracts.ts`                       | Auditoría de rechazos; severidad `WARNING` en el tipo de auditoría. |
| `backend/src/services/kpi/OperationalKpisService.ts` (nuevo)                              | Agregados operativos batch.                                         |
| `backend/src/services/kpiService.ts`, `kpiFlows.ts`                                       | Exponer `getOperationalKpis` por el flujo kpis.                     |
| `backend/src/modules/kpis/application/{contracts,flows}.ts`                               | Método `operational` con la normalización existente.                |
| `backend/src/modules/kpis/http/routes.ts`                                                 | Ruta `POST /api/kpis/operational`.                                  |
| `backend/src/platform/fastify/routeContracts.ts`                                          | Registrar la ruta en el manifest.                                   |
| `backend/src/models/schemas/core.schemas.ts`                                              | `OperationalKpisResponse` y sub-schemas.                            |
| `backend/src/platform/openapi/operations.ts`                                              | Documentar el endpoint.                                             |
| `backend/tests/unit/recordFlows.test.ts`, `tests/fastify-integration/kpis.test.ts`        | Tests de auditoría y del endpoint con datos sembrados.              |
| `frontend/src/services/kpiService.ts` + `types/kpi-api.ts`                                | Cliente y tipos del endpoint.                                       |
| `frontend/src/features/supervisor-dashboard/components/OperationalKpisPanel.tsx` (+ hook) | Panel en Analytics con rangos 7/30d.                                |
| `frontend/src/features/supervisor-dashboard/components/AnalyticsTab.tsx`                  | Montar el panel.                                                    |

## Contratos afectados

- Nuevo `POST /api/kpis/operational` (body `KpiSummaryRequest`, respuesta `OperationalKpisResponse`).
- OpenAPI + SDK regenerados (`check:sdk`); snapshots swagger actualizados.
- Sin migración Prisma: `audit_logs` ya existe.

## Riesgos y rollback

- Volumen de auditoría de rechazos: solo eventos de negocio en la respuesta de punch; el servicio de auditoría ya traga sus propios errores.
- Agregación en memoria acotada al período pedido (mismo límite de rango que el resto de KPIs: 1 año/5 años por empleado).
- Ejemplos de abiertas largas/multi-tramo: listas cortas (top 20) además del conteo total.
- Rollback: revertir el commit; los `PUNCH_REJECTED` ya escritos quedan inertes en `audit_logs`.

## Verificación

```bash
cd backend && npm run check && npm run check:sdk
cd backend && npm run test:api:integration -- tests/fastify-integration/kpis.test.ts && npx vitest run tests/unit/recordFlows.test.ts
cd frontend && npm run check && npm run lint
npm run spec:check && npm run preflight -- --pr
```
