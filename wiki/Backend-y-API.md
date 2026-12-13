# Backend y API

## Rol del backend

`backend/` es una API **Fastify 5** en TypeScript sobre Node.js 26.13. Express está retirado por decisión del proyecto: no se mantiene ni se recrea. El servidor HTTP, los plugins, la validación y los handlers viven en Fastify.

El backend expone `/api/*`, `/api-docs` y `/socket.io`, y también ejecuta los jobs de mantenimiento, auto-cierre, rotación de turnos, backups, auditoría y reportes programados.

## Estructura

| Ruta                     | Responsabilidad                                                                               |
| :----------------------- | :-------------------------------------------------------------------------------------------- |
| `src/modules/`           | Módulos HTTP por dominio: rutas, contratos, aplicación.                                       |
| `src/platform/fastify/`  | Construcción de la app, plugins, error handler, health, validación, docs OpenAPI y streaming. |
| `src/platform/openapi/`  | Operaciones OpenAPI declaradas desde el contrato.                                             |
| `src/services/`          | Casos de uso, acceso a datos, jobs, auditoría, backups, exportación y correo.                 |
| `src/generated/prisma/`  | Cliente Prisma 7 generado. No se edita ni se importa desde `@prisma/client`.                  |
| `src/fastify/runtime.ts` | Ensamblado del runtime: dependencias, flows, scheduler, Socket.IO y cierre ordenado.          |

## Ciclo de una petición

```mermaid
sequenceDiagram
  participant G as Gateway
  participant F as Fastify
  participant A as Auth / rate limit
  participant V as Validación Zod
  participant S as Servicio
  participant P as Prisma
  G->>F: HTTP /api/*
  F->>A: onRequest hooks
  A-->>F: usuario, sesión o 401/429
  F->>V: preHandler validateRequest
  V-->>F: body/query/params tipados
  F->>S: flow del módulo
  S->>P: consulta o transacción
  P-->>S: datos
  S-->>F: resultado
  F-->>G: JSON
```

- `buildFastifyApp` registra el `routeManifest` y cada ruta mutante queda marcada con su validador.
- El body JSON tiene límite de 1 MB; los payloads vacíos se tratan como `undefined` y la obligatoriedad la decide el schema de la ruta.
- `trustProxy` está fijado en 1 salto: el gateway es el único proxy interno.
- Las rutas `/api/health`, `/api/health/ready` y `/api/auth/*` tienen excepciones explícitas de autenticación, rate limit o mantenimiento.

## Módulos y endpoints

| Módulo         | Endpoints principales                                                                                                                                                                                  |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`         | `/api/auth/login`, `/kiosk-login`, `/logout`, `/mfa/setup`, `/mfa/verify`, `/mfa/validate`                                                                                                             |
| `employees`    | `/api/employees`, `/bulk`, `/kiosk`, `/clocking-options`, `/export`, `/:id`                                                                                                                            |
| `users`        | `/api/users`, `/api/users/:id`                                                                                                                                                                         |
| `records`      | `/api/records` (filtros por ejes `phase`, `absenceKind`, `reviewReason`), `/punch`, `/bulk`, `/daily-attendance`, `/auto-close`, `/indicators`, `/integrity/verify`, `/export`, `/:id/resolve-anomaly` |
| `corrections`  | `/api/corrections`, `/:id/history`, `/:id/status`, `/stats`                                                                                                                                            |
| `shifts`       | `/api/shifts/patterns`, `/assignments`, `/schedule/*`, `/monthly-plan`, `/validate-conflicts`                                                                                                          |
| `leaves`       | `/api/leaves`, `/api/leaves/:id`                                                                                                                                                                       |
| `holidays`     | `/api/holidays`, `/bulk`, `/sync`, `/:id`                                                                                                                                                              |
| `kpis`         | `/api/kpis/overview`, `/summary`, `/detailed-report`, `/daily-planning`, `/anomalies`, `/operational`                                                                                                  |
| `shiftReports` | `/api/shift-reports`, `/:id`, `/attendance-novelties`, `/export/:id`                                                                                                                                   |
| `notes`        | `/api/notes`, `/api/notes/:id`                                                                                                                                                                         |
| `meters`       | `/api/meters`, `/api/meters/bulk`                                                                                                                                                                      |
| `emailReports` | `/api/email/*`, `/api/scheduled-reports*`                                                                                                                                                              |
| `configs`      | `/api/configs*`, `/public/company-policy`, `/public/brand-logo`, `/server-time`, `/validate-closure`                                                                                                   |
| `audit`        | `/api/audit-logs`, `/export`, `/cleanup`, `/integrity-status`, `/verify-integrity`                                                                                                                     |
| `admin`        | `/api/admin/*` (solo `Super_Administrador`)                                                                                                                                                            |
| `maintenance`  | `/api/maintenance/seed/phase1`, `/seed/phase2/*`, `/clear-database`                                                                                                                                    |
| `importExport` | `/api/import/preview`, `/api/export/*`                                                                                                                                                                 |

Los contratos exactos están en Swagger UI (`/api-docs`) y en `backend/docs/swagger.json`.

## Contratos y validación

- Los schemas viven en `src/models/schemas/` y usan Zod 4. Se reutilizan para validar requests y para generar OpenAPI.
- Toda ruta `POST`, `PUT`, `PATCH` o `DELETE` debe declarar un preHandler de validación reconocido por `isRequestValidator`.
- `tests/fastify-integration/runtime.test.ts` verifica que el manifiesto no esté vacío, que cada ruta tenga operación OpenAPI y que las mutaciones estén validadas.
- `npm run check:sdk` regenera `docs/swagger.json` y el SDK `frontend/src/types/api-schema.ts`; CI falla si hay deriva sin commit.
- Los módulos siguen un patrón de **flows**: la ruta valida y delega en un objeto de casos de uso, lo que permite testear sin HTTP.
- `AttendanceRecordResponse` declara los ejes del día (`phase`, `absenceKind`, `reviewReason`, `resolvedBy`, `resolvedAt`, `resolution`) y la exportación/vista de records declara `employeeRut` (specs 134 y 145); el vocabulario canónico de estados se deriva en un solo lugar (`backend/src/domain/dayState.ts`, ADR-0038) y el SDK generado es la única fuente del contrato en frontend.
- Existen aserciones de conformidad runtime↔schema para records, exportación, KPI y dashboard: un campo que viaja en runtime sin declararse en OpenAPI se detecta en tests (spec 145).

## Errores

`mapHttpError` normaliza las respuestas:

| Caso                  | HTTP | Body                                                   |
| :-------------------- | :--- | :----------------------------------------------------- |
| `AppError` de negocio | 4xx  | `{ success: false, code, message }`                    |
| `ValidationError`     | 400  | Incluye `errors` con el detalle por campo              |
| Rate limit            | 429  | `Retry-After` + mensaje accionable                     |
| Prisma `P2025`        | 404  | `NOT_FOUND`                                            |
| Prisma `P2002`        | 409  | `CONFLICT` con el campo duplicado                      |
| Error inesperado      | 500  | `Error interno del servidor`; el detalle queda en logs |
| Body demasiado grande | 413  | `PAYLOAD_TOO_LARGE`                                    |
| JSON inválido         | 400  | `INVALID_JSON`                                         |

Los errores 5xx se registran con `requestId`; las excepciones no capturadas y los fallos de backup agotados se envían a Sentry si está configurado. No se filtran stacks ni detalles internos al cliente.

## Rate limits

| Ámbito               | Límite                                              |
| :------------------- | :-------------------------------------------------- |
| API protegida global | 5000 requests / 15 min por IP                       |
| `/api/admin/*`       | 1000 requests / 15 min                              |
| `/api/export/*`      | 10 requests / 15 min                                |
| Login y kiosco       | 5 intentos / min; bloqueo progresivo por IP+usuario |
| MFA                  | 5 intentos / 5 min por usuario                      |

`/api/maintenance` y `/api/admin` quedan fuera del limitador global y usan sus propios guards de rol.

## Jobs y runtime

El backend arranca jobs in-process con locks distribuidos en PostgreSQL:

| Job                       | Frecuencia / disparador                                                                     |
| :------------------------ | :------------------------------------------------------------------------------------------ |
| `processAutoClosures`     | Cada 5 min; cierra jornadas abiertas sobre `max(14, pauta+4)` h, nunca en periodo bloqueado |
| `rotateIndefiniteShifts`  | Cada 5 min; rota asignaciones indefinidas                                                   |
| `dailyMaintenance`        | Diario a la hora configurada (`BACKUP_SCHEDULE_HOUR`)                                       |
| `backupDatabase`          | Diario si `BACKUP_ENABLED=true`; 3 reintentos                                               |
| `rotateAuditLogs`         | Diario y al arrancar                                                                        |
| `initializeScheduler`     | Al arrancar; reanuda reportes programados                                                   |
| `resumeSeedingPhase2Jobs` | Al arrancar; retoma seeding Fase 2 pendiente                                                |

Los jobs respetan el modo mantenimiento, usan `jobTelemetryService` para registrar ejecuciones y exponen su estado en `/api/health` para administradores.

## Reglas de implementación

- Fastify es el único servidor HTTP; no reintroducir Express ni adaptadores legacy.
- Cero `any` en `src/` y cero `console.log`; usar `utils/logger.ts` y `utils/caughtError.ts`.
- No ejecutar consultas iterativas dentro de bucles: batch con `findMany({ where: { id: { in: [...] } } })`.
- No usar `child_process.exec` con interpolación ni `$executeRawUnsafe` concatenado.
- Validar el lote completo, nunca una rebanada parcial.
- Los cambios de contrato actualizan schema, OpenAPI, SDK y pruebas en el mismo PR.

## Referencias

- [ADR-0003: contrato API con guards](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0003-express-zod-openapi-contract-guard.md)
- [ADR-0015: Prisma 7 con driver adapters](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0015-prisma-7-driver-adapters.md)
- [ADR-0018: base Fastify y migración modular](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0018-fastify-base-migracion-modular.md)
- [ADR-0038: ejes del estado del día](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0038-simplificacion-estados-registros.md)
- [Reglas de contratos API](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/rules/api-contracts.md)
- [Swagger UI](http://localhost:4000/api-docs) en desarrollo local.
- [Autenticación y Seguridad](Autenticacion-y-Seguridad.md) y [Datos y Migraciones](Datos-y-Migraciones.md).
