# Plan 140: Regresiones Gate Staging

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **e2e semantic-rejection**: `"Trabajando"` → `"Laborando"` (único envío
   no canónico en `frontend/e2e`, verificado por grep).
2. **Extracción `recordState.ts`**: mover `deriveRecordPhase`,
   `isOpenRecord`, `isAnomalyRecord` desde `calculations.ts` a
   `utils/recordState.ts` con imports type-only (`DailyTimeRecord`,
   `DayPhase` desde `../types/index`). `calculations.ts` importa
   `deriveRecordPhase` desde `./recordState` (uso interno en
   `calculateDailyHours` y `getEmployeeClockingStatus`, sin cambio).
   Repuntar imports en `QuickActionModal.view`, `useQuickActionModalController`,
   `TimeRecordRow`, `AnomaliesModal` y en `calculations.test.ts`
   (predicados desde `./recordState`; el resto desde `./calculations`).
3. **Staging local exact-imagen** (mismo procedimiento que el job `release`
   del CD):
   - `docker buildx bake` (targets backend/frontend/gateway, load) o los
     nombres de imagen del bake `portal-*:${run}` equivalents locales.
   - `.env.staging` desde el ejemplo + `JWT_SECRET` random +
     `SEED_ADMIN_PASSWORD=999.666`.
   - `docker compose -f compose.staging.yaml -f compose.images.yaml up -d --wait`.
   - Playwright acotado: `semantic-rejection` y el test de chunks de
     `startup-regressions` con `E2E_BASE_URL=http://127.0.0.1:8080`,
     `E2E_API_URL=http://127.0.0.1:8080/api`.
   - `docker compose down -v` al terminar.
4. Puertas frontend (`check`, jsdom de archivos tocados, manifiesto) y raíz;
   commit + PR; el merge dispara release-please 8.49.1 cuyo CD revalida el
   gate completo antes de publicar/pinear.

## Archivos a tocar

| Archivo                                                                     | Cambio                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `frontend/e2e/semantic-rejection.spec.ts`                                   | `status: "Laborando"`                                              |
| `frontend/src/utils/recordState.ts`                                         | Nuevo: predicados de ejes (movidos)                                |
| `frontend/src/utils/calculations.ts`                                        | Importa `deriveRecordPhase` desde recordState; salen los 3 helpers |
| `frontend/src/utils/calculations.test.ts`                                   | Import de predicados desde `./recordState`                         |
| `frontend/src/features/time-control/components/QuickActionModal.view.tsx`   | Import desde `utils/recordState`                                   |
| `frontend/src/features/time-control/hooks/useQuickActionModalController.ts` | Ídem                                                               |
| `frontend/src/features/time-control/components/TimeRecordRow.tsx`           | Ídem                                                               |
| `frontend/src/features/dashboard/components/AnomaliesModal.tsx`             | Ídem (saca calculations/dateUtils del grafo dashboard)             |
| `specs/140-regresiones-gate-staging/*`                                      | Spec, plan y tareas                                                |

## Contratos afectados

Ninguno: movimiento mecánico de módulo + fix de dato en un e2e. Sin cambios
de API, props ni comportamiento observable (salvo el grafo de chunks eager
del dashboard, que vuelve al presupuesto).

## Riesgos y rollback

- El staging local consume disco/tiempo de build (imágenes ~minutos);
  mitigado acotando Playwright a los dos specs.
- Si el test de chunks siguiera fallando, la causa está en otro borde del
  grafo (se diagnosticaría desde el PERF_RESULT del staging local antes de
  escalar el fix).
- Rollback: revertir el commit.

## Verificación

```bash
# frontend/
npm run check
npx vitest run src/utils/calculations.test.ts src/tests/features/dashboard/AnomaliesModal.test.tsx
npm run catalog:manifest:check
# staging local (bake + compose.staging) + playwright acotado a los 2 specs
# raíz/
npm run preflight
```
