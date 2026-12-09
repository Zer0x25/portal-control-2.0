# Portal Control

Portal Control es una aplicación de gestión de personal y horarios: marcaje de asistencia, planificación mensual de turnos, permisos y ausencias, feriados, libro de novedades, medidores, comunicaciones, KPIs, reportes y gobernanza/auditoría.

Esta wiki es la puerta de entrada para desarrolladores y operadores. El código y las decisiones canónicas viven en el [repositorio](https://github.com/Zer0x25/portal-control-2.0); aquí se resume el mapa y se enlaza al detalle.

## Empezar

| Si necesitas...                     | Empieza por                                         |
| :---------------------------------- | :-------------------------------------------------- |
| Levantar el proyecto                | [Primeros Pasos](Primeros-Pasos.md)                 |
| Entender los servicios y el stack   | [Arquitectura y Stack](Arquitectura-y-Stack.md)     |
| Configurar el entorno de desarrollo | [Desarrollo Local](Desarrollo-Local.md)             |
| Desplegar u operar producción       | [Despliegue y Operación](Despliegue-y-Operacion.md) |
| Ubicar un módulo o flujo            | [Flujos Funcionales](Flujos-Funcionales.md)         |

## Arquitectura en 30 segundos

```mermaid
flowchart LR
  U[Usuario] --> P[Proxy inverso / TLS]
  P --> G[Gateway Nginx]
  G --> F[Frontend React + Vite]
  G --> B[Backend Fastify]
  B --> PB[PgBouncer<br/>transaction mode]
  PB --> DB[(PostgreSQL 18.4)]
  B --> S[(Backups y uploads<br/>en rutas del host)]
```

El navegador recibe la SPA desde `frontend`; `/api`, `/api-docs` y `/socket.io` se enrutan a `backend`. El backend habla con PostgreSQL a través de PgBouncer y usa una conexión directa (`DIRECT_URL`) para migraciones, seed y transacciones interactivas.

## Stack

| Capa     | Tecnología                                                                         |
| :------- | :--------------------------------------------------------------------------------- |
| Frontend | React 19, Vite, TypeScript, Zustand, TanStack Query/Table, Tailwind CSS, Storybook |
| Backend  | Node.js 26.13, Fastify 5, TypeScript, Prisma 7, Zod, Socket.IO                     |
| Datos    | PostgreSQL 18.4, PgBouncer en `POOL_MODE: transaction`                             |
| Entrega  | Docker Compose, imágenes multi-arch en GHCR, GitHub Actions, release-please        |
| Calidad  | ESLint/Prettier, Vitest, Playwright, ratchets de lint/cobertura, `docs-check`      |

## Enlaces del repositorio

- [Repositorio](https://github.com/Zer0x25/portal-control-2.0)
- [ADRs](https://github.com/Zer0x25/portal-control-2.0/tree/main/docs/adr)
- [Specs](https://github.com/Zer0x25/portal-control-2.0/tree/main/specs)
- [Flujos canónicos](https://github.com/Zer0x25/portal-control-2.0/tree/main/docs/flows)
- [Releases](https://github.com/Zer0x25/portal-control-2.0/releases)
- [CI](https://github.com/Zer0x25/portal-control-2.0/actions/workflows/ci.yml)
- [Fuente de esta wiki](https://github.com/Zer0x25/portal-control-2.0/tree/main/wiki)

## Principios de operación

- **Fastify es el único servidor HTTP.** Express está retirado; no se recrea.
- **Fail-fast con secretos.** Sin `JWT_SECRET` o `SEED_ADMIN_PASSWORD` el arranque falla; no hay fallback débil.
- **PgBouncer en transaction mode.** Las transacciones interactivas y `set_config` usan `withDirectTransaction` con `DIRECT_URL`.
- **Docs as code.** ADRs, specs y esta wiki se revisan por PR. La wiki se publica desde `wiki/` al mergear a `main` ([ADR-0035](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0035-wiki-publicada-desde-wiki.md)).
