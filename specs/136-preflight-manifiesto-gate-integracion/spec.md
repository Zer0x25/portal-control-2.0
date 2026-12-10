# Spec 136: Preflight Manifiesto Gate Integracion

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: N/A (gobernanza CI; recomendación P1 de la spec 135)

## Problema

Dos brechas de gobernanza descubiertas en esta serie:

1. **El preflight default no detecta un manifiesto de catálogo stale.**
   `.agents/skills/ci-preflight/scripts/preflight.cjs` retorna tras
   lint+tipos en modo iteración (línea 117: `if (!pr && !full) return`),
   sin ejecutar `catalog:manifest:check`, `tokens:check` ni `format:check`
   de frontend — todos chequeos baratos y deterministas que **sí** corre CI
   (`validate:ci:coverage`). Evidencia reproducida en esta spec: con el
   manifiesto ensuciado adrede, `npm run preflight` aprueba (exit 0) y
   `npm run preflight -- --pr` falla en `catalog:manifest:check` (exit 1).
   Es exactamente la sorpresa que costó una segunda corrida de CI en el PR
   #204.
2. **`tests/integration` no corre en CI y su runner mezcla suites.**
   `vitest.integration.config.ts` usa `mergeConfig`, que une los `include`
   de la config base (`tests/**/*.test.ts`) con el propio: el runner ejecuta
   145 archivos (unit, raíz y fastify-integration) con fallas de harness
   espurias, y la suite real (13 archivos, 49 tests) quedó sin gate — de ahí
   que dos tests estuvieran rojos por meses (spec 135).

## Alcance

Dentro:

- Preflight: ejecutar en modo default (además de lint+tipos) los chequeos
  deterministas baratos por paquete — backend: `format:check`; frontend:
  `format:check`, `catalog:manifest:check`, `tokens:check`. Las suites de
  tests y `audit:design-system` siguen en `--pr`/`--full`. Actualizar la
  tabla del skill `ci-preflight`.
- Config de integración: `vitest.integration.config.ts` deja de usar
  `mergeConfig` (que concatena `include`) y sobrescribe `test.include` para
  correr **solo** `tests/integration/**/*.test.ts`, conservando timeouts y
  overrides actuales (setup, workers, isolate).
- CI: paso nuevo en el job `Verify backend` que levanta PostgreSQL
  desechable (imagen pre-descargada por el job), fija
  `TEST_DATABASE_URL`/`TEST_DIRECT_URL`/`JWT_SECRET` y ejecuta
  `npm run test:integration:ci`; el resumen del job refleja su resultado.

Fuera (explícito):

- Mover suites de tests al modo default del preflight (siguen en `--pr`;
  el default sigue siendo la pasada rápida de iteración).
- Cambiar la semántica del runner `run-integration-tests.cjs`
  (crea DB si falta, aplica migraciones, deriva `pweb3_test`); en CI la DB
  efímera nace limpia por construcción.
- Tocar asserts o fixtures de la suite (ya verde tras spec 135).

## Criterios de aceptación

- [x] AC1: Given el manifiesto del catálogo desactualizado adrede, When se
      ejecuta `npm run preflight` (default), Then falla en
      `catalog:manifest:check`; Given el árbol limpio, Then el default
      aprueba (exit 0).
- [x] AC2: Given `vitest.integration.config.ts`, When el runner de
      integración ejecuta en una DB de test fresca, Then corre solo los
      13 archivos de `tests/integration` (49 tests) y pasa.
- [x] AC3: Given un PR con cambios backend, When corre CI, Then el job
      `Verify backend` incluye el paso de integración (`tests/integration`
      sobre PostgreSQL desechable) y su resultado cuenta para el resumen
      del job.
- [x] AC4: Given las puertas de raíz (lint budget, `spec:check`,
      `docs:check`, `preflight`, `preflight -- --pr` en la rama), Then
      todo pasa sin errores nuevos.

## Restricciones

El modo default sigue siendo rápido: solo se agregan chequeos de segundos
(prettier --check, manifiesto, tokens). El job CI nuevo reutiliza el
PostgreSQL efímero del job existente (misma imagen pre-descargada) y el
timeout actual de 15 min debe alcanzarlo (suite ≈ 78 s en local + migrate
deploy). Rollback: revertir el commit restaura el comportamiento previo.

## Trazabilidad

- Tests: reproducción stale-manifiesto (exit codes default vs `--pr`
  antes/después), corrida del runner de integración acotada (13/49),
  CI del PR.
- Docs: tabla de modos en `.agents/skills/ci-preflight/SKILL.md`; esta spec.
