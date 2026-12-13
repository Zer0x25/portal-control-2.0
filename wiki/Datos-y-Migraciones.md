# Datos y Migraciones

## Motor y topología

| Pieza       | Detalle                                                                |
| :---------- | :--------------------------------------------------------------------- |
| PostgreSQL  | 18.4, autenticación `scram-sha-256`                                    |
| PgBouncer   | `POOL_MODE: transaction`, runtime del backend                          |
| Volumen     | `postgres_data` montado en `/var/lib/postgresql`                       |
| ORM         | Prisma 7 con driver adapter `@prisma/adapter-pg` sobre `pg.Pool`       |
| Migraciones | `backend/prisma/migrations/` (22 migraciones al cierre de esta página) |
| Seed        | `backend/prisma/seed.ts`, idempotente                                  |

## Dos URLs, dos propósitos

```mermaid
flowchart LR
  B[Backend Fastify] -->|DATABASE_URL| PB[PgBouncer<br/>transaction mode]
  PB --> DB[(PostgreSQL)]
  B -->|DIRECT_URL| DB
  B -->|migrate deploy + seed| DB
```

| URL            | Uso                                                                         |
| :------------- | :-------------------------------------------------------------------------- |
| `DATABASE_URL` | Runtime normal a través de PgBouncer (`?pgbouncer=true&connection_limit=1`) |
| `DIRECT_URL`   | Migraciones, seed, transacciones interactivas y `set_config`                |

PgBouncer en transaction mode no preserva estado de sesión entre transacciones. Por eso:

- Toda transacción interactiva o que use `set_config` pasa por `withDirectTransaction` de `backend/src/services/db.ts`.
- El runtime usa un pool `pg` propio (máximo 10 por defecto, ajustable con `DB_POOL_MAX`).
- El pool directo es independiente (`DB_DIRECT_POOL_MAX`) y solo se crea si `DIRECT_URL` existe.
- El cliente Prisma se extiende (`$extends`) para auditar mutaciones y sellar la integridad de los registros. El auto-audit es una allowlist de dominio (spec 156): solo `TimeRecord`, `Employee`, `ShiftPattern`, `AssignedShift`, `CorrectionRequest`, `LeaveRecord`, `ShiftReport` y `MeterReading`; los modelos de bookkeeping (`PermissionUsage`, `Session`, `MonthlyEmployeeStats`, `AuditLog`, seeds) nunca auditan. Los flujos con auditoría manual rica corren bajo `skipTrigger`/`withoutTriggers` (fuente única por evento, spec 155).

`prisma.config.ts` lee `DIRECT_URL` para todo comando del CLI. En producción, el entrypoint ejecuta `migrate deploy` y `seed` con `DATABASE_URL=$DIRECT_URL`, y luego arranca el servidor con la URL de PgBouncer.

## Modelo de datos

| Dominio       | Modelos                                                                                      |
| :------------ | :------------------------------------------------------------------------------------------- |
| Identidad     | `User`, `ActiveSession`, `Session`, `Account`, `Verification`, `TwoFactor`                   |
| Personal      | `Employee` (RUT, PIN, estado, área, cargo, jornada)                                          |
| Tiempo        | `TimeRecord`, `CorrectionRequest`                                                            |
| Planificación | `ShiftPattern`, `AssignedShift`, `Holiday`, `LeaveRecord`                                    |
| Operación     | `ShiftReport`, `MeterReading`, `QuickNote`                                                   |
| Configuración | `SystemConfig`, `ScheduledReport`, `SystemLock`                                              |
| Analítica     | `MonthlyEmployeeStats`, `KpiSourceRevision` y la vista materializada `monthly_employee_kpis` |
| Auditoría     | `AuditLog`, `SeedingJob`, `SeedingJobLog`                                                    |

Los nombres de tabla y columna están mapeados a `snake_case`; los enums (`UserRole`, `EmployeeStatus`) viven en el schema.

## Integridad y auditoría

- Cada `TimeRecord` tiene `integrityHash`, `integrityPrevHash`, `integrityAlgo` y `integrityVersion`.
- El sello es una cadena por empleado: cada mutación recalcula el hash y encadena el anterior.
- `timeRecordIntegrityService` verifica la cadena por lotes y registra auditoría; `securityAuditService` expone la verificación global.
- Triggers PostgreSQL escriben en `audit_logs` para `employees`, `system_configs` y `time_records` con `SYSTEM_DB_TRIGGER`. En `UPDATE` guardan solo los campos cambiados (más `changedFields`, sin `updated_at`; los cambios solo-de-secreto dejan constancia sin filtrar valores); el no-op no deja fila (spec 157).
- `audit_logs` tiene su propio hash-chain SHA256 (`integrity_hash`, `integrity_prev_hash`, `integrity_algo='SHA256-CHAIN'`, `integrity_version`), espejo del de `time_records` pero único para toda la tabla. Lo estampa un constraint trigger diferido al commit (advisory lock solo en el tail de la transacción) por **todas** las vías de inserción; ninguna vía puede falsear la cadena. `verify_audit_chain()` verifica por segmentos tolerante a los anchors que crea la purga por retención y reporta el punto de ruptura.
- `audit_logs` está particionada mensualmente por rango de `timestamp` (PK `(id, timestamp)`, partición default para fuera de rango). Cada rotación ejecuta `ensure_audit_partitions()` para crear los meses -1..+2; la purga por categorías sigue con `deleteMany`, ahora partición-local.
- La aplicación agrega auditoría de dominio con `actorUsername`, categoría, severidad y resultado. Las categorías son un conjunto cerrado (`backend/src/utils/auditCategories.ts`) y la retención por categoría la aplica `rotateAuditLogs` desde esa misma política: piso legal de 60 meses para `CTRL_HOURS`, 3 meses administrativas, 2 meses de infraestructura y catch-all de 3 meses.
- Un fallo al escribir una fila de auditoría desde `auditService.log` se registra y se cuenta, pero nunca rompe la operación de negocio.
- `DISABLE_INTEGRITY_AUDIT=true` pausa la auditoría automática; debe usarse solo en desarrollo.

## Migraciones

```bash
cd backend

# Desarrollo: crear y aplicar una migración
npx prisma migrate dev --name descripcion_corta

# Aplicar migraciones existentes (usar DIRECT_URL)
npm run db:migrate:deploy

# Estado
npm run db:migrate:status

# Cliente generado
npx prisma generate
```

Reglas:

1. Las migraciones se revisan por PR y se aplican con `DIRECT_URL`; nunca contra PgBouncer.
2. No se usa `db push --accept-data-loss` en runtime.
3. Un cambio de schema incluye migración, cliente generado y pruebas en el mismo PR.
4. No se edita una migración ya aplicada en `main`; se crea una nueva.
5. Un rollback de imagen con una migración ya aplicada puede ser incompatible: revisar el cambio antes de revertir.

## Seed

- El seed es idempotente y se ejecuta en cada arranque del contenedor.
- En producción solo crea el usuario `admin` si falta; exige `SEED_ADMIN_PASSWORD`.
- En desarrollo, sin `SEED_ADMIN_PASSWORD`, usa una clave local conocida.
- `SEED_E2E_USERS=1` crea usuarios de prueba **solo** en staging local; nunca en producción.
- El seeding Fase 2 es un job persistido (`SeedingJob`) con logs y reanudación al arrancar.

## Respaldos

| Variable                           | Uso                                                     |
| :--------------------------------- | :------------------------------------------------------ |
| `BACKUP_ENABLED`                   | Activa el job diario de respaldo                        |
| `BACKUP_PATH`                      | Directorio interno de backups (`./backups` por defecto) |
| `BACKUP_MODE`                      | `auto`, `host` o `docker`                               |
| `BACKUP_DOCKER_CONTAINER`          | Contenedor de PostgreSQL para `pg_dump` en modo docker  |
| `BACKUP_COMPRESS`                  | Compresión del respaldo                                 |
| `BACKUP_SCHEDULE_HOUR`             | Hora del job diario (default 2)                         |
| `BACKUP_KEEP_DAILY/WEEKLY/MONTHLY` | Retención por frecuencia                                |
| `BACKUP_STALE_HOURS`               | Umbral para marcar el respaldo como obsoleto en health  |

- Los backups se escriben en `BACKUP_HOST_PATH` (default `./data/backups`), fuera del ciclo de vida del contenedor.
- La restauración se ejecuta desde el panel de gobernanza o `POST /api/admin/restore` con el nombre del archivo.
- `backupHealthService` expone recencia y último error en `/api/health` para administradores.

## Reglas de consulta

- Prisma 7: importar desde `backend/src/generated/prisma/client`, nunca desde `@prisma/client`.
- No ejecutar `findUnique`/`findFirst` dentro de bucles: batch con `findMany` e `in`.
- No concatenar SQL en `$executeRawUnsafe`; usar `$executeRaw` parametrizado.
- Validar el 100% de los lotes, nunca una muestra o `.slice(0, N)`.
- Usar `toBusinessDateCL`/`parseBusinessDateCL` para fechas de negocio en `America/Santiago`.

## Referencias

- [ADR-0001: PostgreSQL + PgBouncer + URL dual](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0001-postgres-pgbouncer-dual-url.md)
- [ADR-0002: migración y seed en entrypoint](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0002-prisma-migrate-seed-entrypoint.md)
- [ADR-0015: Prisma 7 con driver adapters](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0015-prisma-7-driver-adapters.md)
- [Reglas de base de datos](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/rules/database-architecture.md)
- [Skill de migraciones Prisma](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/skills/prisma-migration-safeguard/SKILL.md)
