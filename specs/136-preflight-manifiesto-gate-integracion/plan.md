# Plan 136: Preflight Manifiesto Gate Integracion

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Preflight** (`.agents/skills/ci-preflight/scripts/preflight.cjs`):
   en `checkPackage`, mover `format:check` antes del early-return de modo
   iteración para ambos paquetes, y para frontend agregar
   `catalog:manifest:check` + `tokens:check` en el mismo tramo. Suites
   (`test:unit:ci`, `test:schemas-refactor`, `test:run:ci`, `test:storybook`)
   y `audit:design-system` quedan tras el guard `--pr`/`--full` como hoy.
   Actualizar la fila "default" de la tabla en `SKILL.md`.
2. **Config Vitest de integración**: reemplazar `mergeConfig` por spread
   explícito de la config base sobrescribiendo `test.include` (y conservando
   `setupFiles`, `maxWorkers: 1`, `fileParallelism: false`, `isolate: true`).
   Verificar tipos con `npm run check` backend.
3. **CI** (`.github/workflows/ci.yml`, job `Verify backend`): paso nuevo
   tras `fastify_integration`:
   - `docker run -d --name pg-integration -e POSTGRES_PASSWORD=postgres
-p 5433:5432 postgres:18.4-alpine` + espera `pg_isready`.
   - `timeout-minutes` del job queda en 15 (validar contra duración real).
   - Env: `JWT_SECRET=test-secret`,
     `TEST_DATABASE_URL` y `TEST_DIRECT_URL` a
     `postgresql://postgres:postgres@localhost:5433/pweb3_test`.
   - `run: npm run test:integration:ci` con `id: backend_integration`;
     incluir su `outcome` en la condición del resumen del job.
   - El runner ya crea la DB (si falta), aplica `migrate deploy` y corre
     Vitest con la config corregida; en el runner efímero no hay estado previo.
4. Verificación: reproducción stale-manifiesto (default debe fallar ahora;
   limpio debe aprobar), runner acotado 13/49 en DB fresca local, puertas
   raíz + `preflight -- --pr`.

## Archivos a tocar

| Archivo                                             | Cambio                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `.agents/skills/ci-preflight/scripts/preflight.cjs` | `format:check` (ambos) + `catalog:manifest:check`/`tokens:check` (frontend) en modo default |
| `.agents/skills/ci-preflight/SKILL.md`              | Fila de modo default actualizada                                                            |
| `backend/vitest.integration.config.ts`              | Include acotado a `tests/integration/**` sin mergeConfig                                    |
| `.github/workflows/ci.yml`                          | Paso de integración desechable en `Verify backend` + resumen                                |
| `specs/136-preflight-manifiesto-gate-integracion/*` | Spec, plan y tareas                                                                         |

## Contratos afectados

Ninguno en runtime ni en API. Cambia la experiencia de validación local
(preflight default más estricto) y la cobertura de CI (job backend suma la
suite `tests/integration`).

## Riesgos y rollback

- `format:check` en default agrega segundos por paquete; acotado a `src/**`
  ya configurado en cada paquete.
- La suite de integración es secuencial y toca DB real: en CI nace limpia;
  si algún test acoplara estado entre corridas, fallaría en la primera
  corrida del PR y se corrige el test (fuera del alcance salvo evidencia).
- Rollback: revertir el commit.

## Verificación

```bash
# raíz: reproducción + limpieza
npm run preflight            # con manifiesto stale: debe FALLAR (AC1)
npm run preflight            # limpio: debe aprobar
npm run preflight -- --pr
# backend/
npm run check
TEST_DATABASE_URL=... TEST_DIRECT_URL=... npm run test:integration:ci   # 13 archivos / 49 tests (AC2)
# raíz/
npm run lint:budget && npm run spec:check && npm run docs:check
```
