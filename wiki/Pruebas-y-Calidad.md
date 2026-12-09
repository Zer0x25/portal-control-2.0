# Pruebas y Calidad

## Capas de prueba

| Capa                | Herramienta                           | Qué cubre                                                    |
| :------------------ | :------------------------------------ | :----------------------------------------------------------- |
| Backend unitario    | Vitest 5                              | Servicios, reglas, schemas, utilidades                       |
| Backend contratos   | Vitest + snapshots                    | Schemas, exports y Swagger generado                          |
| Backend integración | Vitest + PostgreSQL                   | Servicios con base real y migraciones                        |
| Backend HTTP        | Vitest + Fastify + PostgreSQL efímero | Rutas, manifiesto, validación, auth y contrato OpenAPI       |
| Frontend jsdom      | Vitest + Testing Library + MSW        | Componentes, hooks y features                                |
| Frontend browser    | Vitest browser mode                   | Comportamiento en navegador real                             |
| Storybook           | Vitest + addon-vitest                 | Smoke y accesibilidad de stories                             |
| E2E funcional       | Playwright                            | Flujos completos contra staging                              |
| E2E visual          | Playwright                            | Regresión visual con baseline y timezone `America/Santiago`  |
| E2E performance     | Playwright + Lighthouse               | Métricas de render y carga                                   |
| Guardrails          | ESLint + Vitest                       | Capas, design system, cliente HTTP, query keys, CSS, z-index |

## Comandos backend

```bash
cd backend

npm run check            # TypeScript + guards de módulos y feriados
npm run lint             # ESLint
npm run test:unit        # Unitarios, sin DB
npm run test:coverage    # Cobertura con ratchet
npm run test:integration # Integración con TEST_DATABASE_URL
npm run test:api:integration # PostgreSQL 18.4 efímero en Docker
npm run validate:ci      # Formato, lint, check, SDK, schemas y build
npm run validate:ci:coverage # Igual, con cobertura
```

- `test:api:integration` crea un contenedor PostgreSQL propio en tmpfs, aplica migraciones y ejecuta la suite HTTP. Nunca reutiliza la base de desarrollo.
- `test:integration` usa `TEST_DATABASE_URL` y `TEST_DIRECT_URL`; si `TEST_DATABASE_URL` falta, deriva una base `pweb3_test` desde `DATABASE_URL` y usa `DIRECT_URL` como conexión directa.
- Los tests unitarios mockean servicios y no requieren base.

## Comandos frontend

```bash
cd frontend

npm run check             # TypeScript
npm run lint              # ESLint
npm run test:jsdom        # Vitest jsdom
npm run test:browser      # Vitest browser
npm run test:storybook    # Smoke + a11y de stories
npm run test:coverage     # Cobertura con ratchet
npm run test:guardrails   # Guardrails de arquitectura
npm run validate:ci       # Suite completa
npm run validate:ci:coverage
```

`validate:ci` encadena formato, lint budget, TypeScript, tests, manifiesto del catálogo, tokens, auditoría del design system, build de Storybook, build de producción, runtime de Storybook y bundle budget.

## E2E y staging

```bash
# desde la raíz del repositorio
cp .env.staging.example .env.staging
# completar JWT_SECRET y SEED_ADMIN_PASSWORD
npm run staging:up
npm run e2e:staging
npm run perf:staging
```

- Playwright corre contra `http://127.0.0.1:8080`.
- `functional` cubre los flujos; `visual` compara snapshots; `perf` mide render y carga.
- La regresión visual fija `timezoneId: America/Santiago`; sin eso el baseline no coincide consigo mismo.
- El gate de release ejecuta `functional`; la regresión visual es diagnóstica y no bloquea el release.
- Los reportes quedan en `frontend/playwright-report/` y `scripts/logs/tests/`.

## Ratchets

| Ratchet            | Valor actual              | Aplicación                          |
| :----------------- | :------------------------ | :---------------------------------- |
| ESLint             | 0 / 0                     | `lint-budget.json`, pre-commit y CI |
| Cobertura backend  | L 17 / F 20 / B 10 / S 16 | `backend/vitest.config.ts`          |
| Cobertura frontend | L 34 / F 29 / B 27 / S 33 | `frontend/vite.config.ts`           |
| Bundle budget      | Solo baja                 | `frontend/performance-budget.json`  |
| Rutas sin validar  | 0                         | `routeManifest` en tests HTTP       |
| Docs/wiki          | 0 enlaces rotos           | `docs:check` y `wiki:check`         |

Los umbrales solo pueden subir. Si una mejora real de cobertura lo justifica, se actualiza el umbral en el mismo PR.

## Preflight local

```bash
npm run preflight          # gobernanza y formato de los cambios
npm run preflight -- --pr  # suma suites locales de los paquetes afectados
```

El preflight:

1. Ejecuta `secrets:scan`, `spec:check`, `docs:check` y `wiki:check`.
2. Verifica formato de Markdown y archivos tocados.
3. Detecta si cambiaron backend, frontend o stories.
4. Corre lint, tipos y tests de los paquetes afectados.
5. Si no puede calcular el diff con `origin/main`, ejecuta la pasada completa.

## Hooks

| Hook         | Qué hace                                                                                         |
| :----------- | :----------------------------------------------------------------------------------------------- |
| `pre-commit` | `lint-staged` + `lint-budget`                                                                    |
| `commit-msg` | Valida Conventional Commits                                                                      |
| `pre-push`   | Solo si el push toca `main`: secretos, specs y docs, más `validate:ci` de los paquetes afectados |

En ramas normales el push es rápido; el CI del PR cubre la validación. El push directo a `main` sí ejecuta los gates.

## Convenciones de contribución

- Commits en formato `tipo(scope opcional): mensaje`, sin emojis.
- Títulos de PR con el mismo formato; CI los valida.
- Un cambio de comportamiento actualiza su flujo en `docs/flows/` en el mismo PR.
- Un cambio arquitectónico permanente se registra como ADR.
- Un cambio de contrato actualiza OpenAPI y SDK.
- Un cambio de UI actualiza stories y pasa los guardrails.
- Un cambio de onboarding u operación actualiza `wiki/`.

## Referencias

- [ADR-0008: ratchets de calidad](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0008-ratchets-calidad.md)
- [ADR-0012: gobernanza robusta](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0012-rock-solid-governance.md)
- [ADR-0014: CI por cambios](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0014-ci-por-cambios-ahorro-minutos.md)
- [ADR-0016: E2E contra staging local](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0016-e2e-staging-local.md)
- [ADR-0028: stack de testing frontend](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0028-frontend-testing-stack.md)
- [ADR-0033: Storybook agéntico](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0033-storybook-agentic-integration.md)
- [Skill de preflight CI](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/skills/ci-preflight/SKILL.md)
