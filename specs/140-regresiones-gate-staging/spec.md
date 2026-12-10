# Spec 140: Regresiones Gate Staging

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: specs 129, 137, 138 (regresiones detectadas por el gate de staging del CD en el release 8.49.0)

## Problema

El job de staging del CD (exact-images + Playwright functional) falló en el
release 8.49.0 por dos regresiones de la serie reciente — invisibles para el
CI de PR (que no corre la suite e2e funcional):

1. `e2e/semantic-rejection.spec.ts` crea un registro vía API con
   `status: "Trabajando"` (valor legado inventado por el test). Desde la
   spec 129 el schema de escritura exige el enum canónico y responde 400
   `VALIDATION_ERROR`. En 8.48 (pre-129) el valor pasaba.
2. `e2e/startup-regressions.spec.ts` "Dashboard defers route, modal, and
   action-only timezone chunks" detecta `date-utils`/`dateUtils` eager en la
   ruta dashboard. Causa: la spec 138 hizo que `AnomaliesModal` (montado en
   dashboard) importe `isOpenRecord` desde `utils/calculations`, que importa
   `parseDateOnlyUTC` desde `utils/dateUtils` (→ `date-fns-tz`): la ruta
   dashboard arrastra esos chunks eager, contra el presupuesto de deferral.

Consecuencia: el CD no publicó imágenes ni pineó digests para 8.49.0;
producción sigue en 8.48.0 (correcto por diseño del gate).

## Alcance

Dentro:

- `semantic-rejection.spec.ts`: usar el status canónico `"Laborando"` al
  crear el registro del escenario.
- Extraer los predicados de ejes a `frontend/src/utils/recordState.ts`
  (módulo liviano, solo tipos): `deriveRecordPhase`, `isOpenRecord`,
  `isAnomalyRecord`. `calculations.ts` los consume desde ahí; los sitios de
  la spec 138 (QuickActionModal.view, su controller, TimeRecordRow,
  AnomaliesModal) importan desde `recordState`, sacando a `calculations`
  (y su dependencia `dateUtils`) del grafo eager del dashboard.
- Verificar con staging local exact-imagen (bake + compose.staging +
  Playwright acotado a los dos specs) que ambos pasan, igual que en CI.

Fuera (explícito):

- Rediseñar el presupuesto de chunks o el test de startup-regressions
  (el presupuesto es correcto; el grafo era el problema).
- Otros specs e2e funcionales más allá de los dos fallidos (el gate
  completo lo revalida el CD en el release 8.49.1).
- Despliegue: este cambio entra por release-please 8.49.1 (el tag 8.49.0 ya
  existe y su CD construye desde el tag); el despliegue en servidor es la
  operación posterior separada con su respaldo ya tomado.

## Criterios de aceptación

- [x] AC1: Given el escenario de rechazo semántico, When crea el registro con
      `status: "Laborando"`, Then la API responde 200 y el flujo completo
      del spec pasa en staging local.
- [x] AC2: Given la ruta dashboard, When se carga en staging local, Then el
      test "Dashboard defers route, modal, and action-only timezone chunks"
      pasa (sin chunks timezone eager); `AnomaliesModal` no importa desde
      `utils/calculations`.
- [x] AC3: Given `calculations.test.ts` y las suites de componentes de la
      spec 138, Then siguen verdes (los predicados solo cambiaron de módulo).
- [x] AC4: Given el fix mergeado, When release-please publica 8.49.1, Then
      su CD (staging gate completo) queda en verde y pineó digests nuevos.

## Restricciones

La extracción a `recordState.ts` es movimiento mecánico: misma lógica,
mismos nombres exportados para los predicados. Ningún cambio de
comportamiento observable más allá de sacar `calculations`/`dateUtils` del
grafo eager del dashboard. Rollback: revertir el commit (el gate vuelve a
fallar igual que con 8.49.0).

## Trazabilidad

- Tests: `e2e/semantic-rejection.spec.ts`, `e2e/startup-regressions.spec.ts`
  en staging local exact-imagen; jsdom existente sin cambios de expectativas.
- Evidencia: corrida CD 48667221534 (fallo en staging gate, job release).
