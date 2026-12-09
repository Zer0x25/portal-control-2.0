# Desarrollo Local

Esta página asume que ya completaste [Primeros Pasos](Primeros-Pasos.md). Aquí están los comandos, el entorno y las verificaciones del día a día.

## Entorno

| Archivo                 | Uso                                                                   |
| :---------------------- | :-------------------------------------------------------------------- |
| `backend/.env`          | Variables del backend local. Se carga con `--env-file-if-exists`.     |
| `.env` (raíz, opcional) | Solo para parámetros de `compose.db.dev.yaml` (`DB_HOST_PORT`, etc.). |
| `.env.staging`          | Staging local; se crea desde `.env.staging.example`.                  |
| `.nvmrc`                | Node 26.13.0.                                                         |

`JWT_SECRET` es obligatorio y no tiene fallback. `DISABLE_INTEGRITY_AUDIT=true` y `DISABLE_HOLIDAY_AUTOSYNC=true` son útiles en desarrollo para evitar jobs y llamadas externas.

## Comandos de la raíz

| Comando                     | Qué hace                                                                |
| :-------------------------- | :---------------------------------------------------------------------- |
| `npm run dev`               | Levanta PostgreSQL y arranca backend, frontend y Storybook en paralelo. |
| `npm run dev:up`            | Solo PostgreSQL 18.4 en Docker (puerto 5433).                           |
| `npm run dev:down`          | Detiene PostgreSQL sin borrar el volumen.                               |
| `npm run staging:up`        | Construye y levanta el staging local completo en `:8080`.               |
| `npm run staging:logs`      | Logs del staging local.                                                 |
| `npm run staging:down`      | Detiene staging; añade `-v` al comando para borrar datos.               |
| `npm run e2e:staging`       | Playwright contra staging local.                                        |
| `npm run perf:staging`      | Batería de performance contra staging local.                            |
| `npm run preflight`         | Gobernanza, formato Markdown, lint y tipos de los paquetes afectados.   |
| `npm run preflight -- --pr` | Preflight con las suites locales de los paquetes afectados.             |
| `npm run docs:check`        | Enlaces relativos y consistencia del índice de ADRs.                    |
| `npm run wiki:check`        | Consistencia de `wiki/` (Home, Sidebar y páginas huérfanas).            |
| `npm run lint:budget`       | Verifica el ratchet de warnings ESLint (0/0).                           |
| `npm run secrets:scan`      | Busca credenciales en el árbol de trabajo.                              |

## Backend

```bash
cd backend
npm run check           # TypeScript + guards de módulos
npm run lint            # ESLint
npm run check:sdk       # Swagger/SDK sincronizados
npm run validate:ci     # Suite completa de validación
npm run test:unit       # Tests unitarios
npm run test:coverage   # Cobertura (ratchet)
npm run test:api:integration  # Fastify + PostgreSQL efímero (requiere Docker)
```

Comandos de base de datos:

```bash
cd backend
npx prisma generate
npm run db:migrate:deploy
npm run db:migrate:status
npx prisma db seed
```

- `db:migrate:deploy` usa `DIRECT_URL`; no apuntes migraciones a PgBouncer.
- El seed es idempotente y se ejecuta en cada arranque del contenedor en producción.
- Prisma 7: imports desde `src/generated/prisma/client`, nunca desde `@prisma/client`.

## Frontend

```bash
cd frontend
npm run check             # TypeScript
npm run lint              # ESLint + guardrails
npm run validate:ci       # Suite completa de validación
npm run test              # Vitest
npm run test:coverage     # Cobertura (ratchet)
npm run storybook         # Catálogo en :6006
npm run build             # Build de producción
```

El frontend usa un único cliente HTTP (`src/services/apiClient.ts`) y el design system certificado en `src/components/ui/`. Las capas `components`, `containers`, `views` y `hooks` tienen guardrails; no las saltes.

## Staging local

El staging local replica la topología de producción (`db` → `pgbouncer` → `backend` → `frontend` → `gateway`) con `NODE_ENV=production` y builds de los Dockerfiles de producción.

```bash
cp .env.staging.example .env.staging
# completar JWT_SECRET y SEED_ADMIN_PASSWORD
npm run staging:up
```

- Entrada única: <http://localhost:8080>.
- Base propia `pweb3_staging`, volúmenes y red propios.
- `SEED_E2E_USERS=1` crea usuarios de prueba solo en staging local; nunca en producción.
- Usa siempre `--env-file .env.staging` (los scripts ya lo hacen).

## Verificaciones antes de un PR

```bash
npm run preflight -- --pr
```

El preflight combina los cambios locales con el diff contra `origin/main` y selecciona backend/frontend según las áreas tocadas. Si Git no puede calcular el diff, corre la pasada completa.

## Hooks

- `pre-commit`: lint-staged + `lint:budget`.
- `commit-msg`: Conventional Commits.
- `pre-push`: si el push toca `main`, ejecuta `secrets:scan`, `spec:check`, `docs:check` y `validate:ci` de los paquetes afectados. En ramas normales no valida nada; el CI del PR cubre la validación.

## WSL

- Mantén el repo en `/home/...`, no en `/mnt/c/...`.
- Verifica `docker version` y `docker compose version` dentro de la distro.
- Si Docker Desktop no está integrado, instala Docker Engine dentro de WSL.

## Siguiente

- [Despliegue y Operación](Despliegue-y-Operacion.md) para producción.
- [Flujos Funcionales](Flujos-Funcionales.md) para ubicar módulos y rutas.
