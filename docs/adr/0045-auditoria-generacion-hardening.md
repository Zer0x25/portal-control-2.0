# ADR-0045: Política única de generación de auditoría

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x

## Contexto

La auditoría se producía desde tres fuentes sin coordinación: audit manual
(`backend/src/services/auditService.ts:59`), auto-auditoría de la extensión
Prisma (`backend/src/services/db.ts:97`, categoría forzada y `details` mínimo)
y triggers SQL sobre 3 tablas (`audit_trigger_func`). Sin una regla de fuente
única, un evento podía registrarse dos veces cuando el flujo auditaba manual
sin `skipTrigger` (staging: `USER_CREATE` 165 manuales `OPERATIONS` + 165
automáticos `USER_MGMT`), la propia rotación se auto-auditaba (282 filas
`*_DELETEMANY`), y el bug `PERMISSIONUSAGE_UPSERT` (fix previo, commit
implícito en spec 128/ADR-0037) mostró que cada fila automática además emite
`auditLog:created` y dispara refetches en visores. Las categorías eran strings
libres definidos en tres lugares no coincidentes (writers, tipo TS frontend,
listas de retención), con duplicado semántico `SEGURIDAD`/`SECURITY` y
categorías sin regla de purga (`SHIFT_MGMT`, `SYSTEM_ERROR`).

## Decisión

1. **Fuente única por evento.** Todo flujo con audit manual rico ejecuta sus
   mutaciones bajo `skipTrigger` (dependencia `withoutTriggers` inyectada en
   la composición, patrón de employees) para que la extensión no duplique.
   Los modelos de bookkeeping puro (`PermissionUsage`, `Session`,
   `MonthlyEmployeeStats`, sesiones, configs, jobs) están en
   `auditIgnoredModels` y nunca generan auditoría automática. Los jobs de
   mantenimiento corren bajo `skipTrigger`.
2. **Taxonomía cerrada y única.** `AUDIT_CATEGORIES`
   (`backend/src/services/auditCategories.ts`) es la lista canónica de
   categorías de escritura; deriva el tipo `AuditCategory` usado por
   `auditService` y la extensión. `SEGURIDAD` queda como alias legado solo
   para lectura/purga histórica. Las acciones son constantes estilo
   `EMPLEADO_ESTADO_CAMBIADO`; el valor variable viaja en `details`.
3. **Retención declarativa y completa.** La política vive junto a la
   taxonomía (legal 5 años `CTRL_HOURS`; administración 3 meses;
   infraestructura 2 meses) y `rotateAuditLogs` la aplica más un catch-all
   para categorías desconocidas o nulas >3 meses. El `cleanup` manual respeta
   siempre el piso legal de 5 años para `CTRL_HOURS`.

## Alternativas consideradas

1. Allowlist invertida del auto-audit (solo modelos sensibles) — descartada
   en este alcance: es P1 de la spec 155, cambia cobertura de golpe y merece
   inventario modelo a modelo.
2. Enum de categorías en BD/Prisma — descartada: impone migración de tipos y
   churn en todas las filas históricas; la constante + tipos TS logran el
   cierre sin tocar datos.
3. Limpiar el histórico duplicado — descartada por decisión del usuario: se
   hará limpieza completa de DB aparte.

## Consecuencias

Positivas:

- Un evento de dominio = una fila de auditoría con contexto rico; se corta el
  acoplamiento auto-audit → socket → refetch que causó bucles.
- Taxonomía y retención imposibles de desincronizar por omisión: toda
  categoría nueva o desconocida tiene purga definida.
- El índice `(action, timestamp DESC)` sostiene el filtro exacto por acción.

Negativas / costos aceptados:

- `details` automáticos siguen siendo mínimos (solo modelo/operación/id) para
  los modelos que permanezcan auto-auditados.
- Filas históricas `SEGURIDAD` y acciones con texto libre permanecen hasta la
  limpieza completa de DB ya decidida.
- Un flujo nuevo que olvide `withoutTriggers` duplicará: el mecanismo de
  defensa es la convención + tests de los flujos existentes, no el compilador.

## Referencias

- `specs/155-auditoria-generacion-hardening/spec.md` — criterios AC1–AC7.
- `backend/src/services/auditCategories.ts` — taxonomía y retención.
- `backend/src/services/db.ts` — `auditIgnoredModels` y auto-auditoría.
- ADR-0037 (spec 128) — origen del tracker de uso de permisos.
