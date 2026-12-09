# Arquitectura y Stack

## Vista general

Portal Control es un monorepo con dos aplicaciones y un stack de datos:

| Componente  | Responsabilidad                                                                                                                                     |
| :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/` | SPA React 19 + Vite + TypeScript. Estado local con Zustand, estado remoto con TanStack Query, tablas/formularios con TanStack y primitivas propias. |
| `backend/`  | API Fastify 5 + TypeScript. Módulos HTTP, casos de uso, Prisma 7, Socket.IO, jobs y auditoría.                                                      |
| `db`        | PostgreSQL 18.4. Autenticación SCRAM-SHA-256.                                                                                                       |
| `pgbouncer` | Pooler en `POOL_MODE: transaction`. Runtime del backend.                                                                                            |
| `gateway`   | Nginx interno. Único borde de la aplicación; enruta SPA, API, docs y WebSocket.                                                                     |

## Topología

```mermaid
flowchart TB
  subgraph Host[Docker Compose]
    G[gateway :80]
    F[frontend :80]
    B[backend :4000]
    PB[pgbouncer :5432]
    DB[(db :5432)]
  end
  P[Proxy inverso / TLS] --> G
  G -->|/| F
  G -->|/api/ · /api-docs · /socket.io/| B
  B -->|DATABASE_URL| PB
  PB --> DB
  B -->|DIRECT_URL: migraciones, seed, transacciones| DB
  B --> FS[(backups / uploads)]
```

En producción, `gateway`, `frontend` y `backend` comparten la red externa `proxy_net`; solo el gateway se conecta al proxy inverso. `db` y `pgbouncer` quedan en la red interna del proyecto.

## Flujo de una petición

1. El proxy externo termina TLS y envía al `gateway`.
2. `gateway` sirve la SPA desde `frontend` o enruta `/api/`, `/api-docs` y `/socket.io/` a `backend`.
3. Fastify valida el contrato con Zod, resuelve permisos y ejecuta el caso de uso.
4. Prisma usa `DATABASE_URL` (PgBouncer) para el runtime. Las transacciones interactivas y `set_config` usan `withDirectTransaction` con `DIRECT_URL`.
5. La respuesta vuelve por el gateway; los eventos en tiempo real salen por Socket.IO.

## Backend

`backend/src/` se organiza en:

| Directorio          | Contenido                                                                                                     |
| :------------------ | :------------------------------------------------------------------------------------------------------------ |
| `modules/`          | Módulos HTTP por dominio: auth, employees, records, shifts, leaves, holidays, kpis, reports, governance, etc. |
| `platform/fastify/` | Construcción de la app, plugins, docs OpenAPI, health, contexto de request.                                   |
| `platform/openapi/` | Operaciones OpenAPI generadas desde el contrato.                                                              |
| `services/`         | Casos de uso, acceso a datos, jobs, auditoría, backups, exportación.                                          |
| `generated/prisma/` | Cliente Prisma 7 generado. No se edita ni se importa desde `@prisma/client`.                                  |

Invariantes clave:

- Fastify es el único servidor HTTP; Express está retirado.
- PgBouncer en transaction mode; transacciones interactivas por `DIRECT_URL`.
- Prisma 7 con driver adapter `pg`; imports desde `src/generated/prisma/client`.
- Cero `any` en producción y `console.log` prohibido; usar loggers estructurados.

## Frontend

`frontend/src/` sigue una separación por capas:

| Capa                 | Responsabilidad                                                            |
| :------------------- | :------------------------------------------------------------------------- |
| `features/`          | Dominios de UI: dashboard, time-control, planning, kiosk, governance, etc. |
| `components/ui/`     | Primitivas certificadas del design system.                                 |
| `components/layout/` | Shell, navegación y layout persistente.                                    |
| `hooks/`             | Reglas de negocio y hooks de datos.                                        |
| `services/`          | Cliente HTTP único y servicios por dominio.                                |
| `store/`             | Estado local con Zustand; el estado remoto vive en TanStack Query.         |

Reglas: tokens semánticos (no clases HEX arbitrarias), primitivas canónicas, un solo cliente HTTP, capas `components`/`containers`/`views`/`hooks` y guardrails en CI.

## Datos y jobs

- PostgreSQL 18.4 con volumen persistente `postgres_data`.
- Migraciones y seed idempotente en el entrypoint del backend, con `DIRECT_URL`.
- Jobs: auto-cierre de marcajes, rotación de turnos, mantenimiento diario, backups, rotación de auditoría y seeding.
- Backups y uploads se escriben en rutas del host (`BACKUP_HOST_PATH`, `UPLOADS_HOST_PATH`).

## Decisiones relacionadas

| ADR                                                                                                                 | Tema                              |
| :------------------------------------------------------------------------------------------------------------------ | :-------------------------------- |
| [ADR-0001](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0001-postgres-pgbouncer-dual-url.md)    | PostgreSQL + PgBouncer + URL dual |
| [ADR-0002](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0002-prisma-migrate-seed-entrypoint.md) | Migración y seed en entrypoint    |
| [ADR-0005](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0005-gitops-portainer-ghcr.md)          | GitOps con GHCR + Portainer       |
| [ADR-0006](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0006-gateway-nginx-proxy-net.md)        | Gateway Nginx + `proxy_net`       |
| [ADR-0015](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0015-prisma-7-driver-adapters.md)       | Prisma 7 con driver adapters      |
| [ADR-0018](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0018-fastify-base-migracion-modular.md) | Base Fastify y migración modular  |
| [ADR-0020](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0020-design-system-governance.md)       | Design system y gobernanza        |
| [ADR-0034](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0034-renamespace-roles.md)              | Renamespace de roles              |

El índice completo está en [docs/adr](https://github.com/Zer0x25/portal-control-2.0/tree/main/docs/adr).
