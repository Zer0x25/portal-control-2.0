# Plan 149: Cierre Automatico Correcciones Pendientes

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. En `ClosureValidationService.applyAccountingAutoClosure`, dentro de la
   transacción directa existente (advisory lock `accounting_lock_date`):
   leer el lock vigente, calcular el corte efectivo
   `max(closureCandidate, currentLockDate)` y hacer batch-fetch de las
   `CorrectionRequest` en `pending` cuya jornada tenga `date <= corte`.
2. Expirarlas con un solo `updateMany` condicional (`status='pending'`):
   `status='rejected'`, `resolvedBy=actor`, `resolvedAt=now`,
   `rejectionReason='Período cerrado contablemente...'`. Crear las auditorías
   `CORRECTION_REQUEST_STATUS_UPDATED` por solicitud con `createMany`, con el
   mismo shape que escribe `CorrectionService.updateStatus` para que
   `getHistory` las lea sin fallback.
3. Si el candidato no avanza el lock (`applied=false`), aun así se ejecuta el
   barrido (2) antes de retornar: sana zombies de cierres anteriores. Si avanza,
   la expiración precede al `upsert` de `accounting_lock_date` en la misma
   transacción, así nunca existe un estado confirmado con lock avanzado y
   pendientes dentro del período.
4. Retornar `expiredPendingCorrections` (conteo) junto al resultado actual;
   `adminFlows.accountingClose` lo suma al mensaje. Emitir
   `correctionRequest:updated` por solicitud expirada y los `auditLog:created`
   correspondientes solo después del commit.
5. Frontend: tipar el conteo en `AdminActionResult` (el mensaje con el conteo ya
   viene del backend; sin cambios de UI).

## Archivos a tocar

| Archivo                                                 | Cambio                                                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `backend/src/services/closureValidationService.ts`      | Barrido de expiración atómico en `applyAccountingAutoClosure`; retorno con conteo; emisión post-commit |
| `backend/src/modules/admin/application/flows.ts`        | Mensaje del cierre menciona las expiradas                                                              |
| `backend/src/modules/admin/application/contracts.ts     | Tipo del puerto `accountingClose` suma el conteo                                                       |
| `frontend/src/services/healthService.ts`                | `AdminActionResult.expiredPendingCorrections?: number`                                                 |
| `backend/tests/fastify-integration/dataConfigs.test.ts` | Tests de aceptación AC1–AC5                                                                            |
| `docs/flows/portal-trabajador-y-correcciones.md`        | Nota del efecto del cierre sobre pendientes                                                            |

## Contratos afectados

- `POST /api/admin/trigger-accounting-autoclose`: el `data` suma
  `expiredPendingCorrections` (aditivo; la operación no declara esquema de
  respuesta en OpenAPI, sin cambios en `swagger.json` ni SDK).
- Sin cambios de Prisma, rutas, permisos ni estados nuevos: se reutiliza
  `rejected` + `rejectionReason`.

## Riesgos y rollback

- Riesgo: expirar una solicitud que un supervisor iba a aprobar minutos después.
  Mitigación: el corte es el fin del mes `n-2` (ventana de revisión de ~30-60
  días) y el actor del disparo/manual queda en `resolvedBy`; el trabajador ve el
  motivo de cierre en su portal e historial.
- Riesgo: volumen de pendientes al primer barrido (todas las zombies históricas).
  Mitigación: `findMany`/`updateMany`/`createMany` batch, sin N+1; el barrido es
  idempotente (condicional `pending`).
- Rollback: revertir el servicio; lo ya expirado permanece `rejected` con motivo
  explícito, que es el estado final correcto.

## Verificación

```bash
cd backend
npx vitest run tests/unit/correctionServiceSeal.anti-regression.test.ts
npm run test:api:integration -- tests/fastify-integration/dataConfigs.test.ts -t "cierre automático"
npm run check
npm run lint
cd ../frontend && npm run check && npm run lint
npm run spec:check && npm run docs:check
```
