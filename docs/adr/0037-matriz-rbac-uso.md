# ADR-0037: Persistencia del uso de permisos con flush amortiguado

- Estado: Aceptado
- Fecha: 2026-12-09
- Autores: zer0x

## Contexto

Las revisiones periódicas de la matriz RBAC (specs 124–127) necesitan saber
qué permisos se ejercen de verdad. El guard
(`backend/src/platform/fastify/permissions/guard.ts`) autoriza cada request,
pero escribir en BD en cada request agregaría una escritura por petición HTTP
sobre PgBouncer en modo transacción, justo en el camino caliente.

## Decisión

El guard registra el uso en un acumulador en memoria del proceso
(`permissionUsageTracker`). Un flush cada 60 s por defecto
(`PERMISSION_USAGE_FLUSH_MS`) y uno final al cerrar la app vuelcan el buffer
a la tabla `permission_usage` (`permission_key` única, `last_used_at`,
`use_count`) mediante upserts en una transacción acotada al tamaño del
catálogo (≤60 claves). Si el flush falla, el buffer se restaura íntegro para
el próximo intento: la analítica nunca bloquea ni tumba una request. Se
pierde como máximo el uso acumulado desde el último flush si el proceso
muere sin cerrar limpio.

## Alternativas consideradas

1. Escritura por request — descartada: una fila de escritura por petición
   satura el pool y acopla la latencia de la autorización a la BD.
2. Analítica solo en memoria (sin persistir) — descartada: se pierde al
   reiniciar y no sirve para revisiones de 90 días entre despliegues.
3. Contadores por rol/usuario — descartada por alcance: la revisión decide
   sobre la matriz (permiso × rol), no sobre personas; el detalle por
   usuario ya existe en la auditoría de acciones.

## Consecuencias

Positivas:

- Costo por request: un incremento en un `Map` en memoria.
- Dato histórico estable entre reinicios para detectar permisos sin uso
  en >90 días.

Negativas / costos aceptados:

- Pérdida de ≤60 s de conteos ante un crash (analítica, no auditoría: la
  evidencia legal sigue en los logs de auditoría de acciones).
- Los permisos `pages.*` no pasan por el guard de API: su uso no se mide y
  la UI los excluye de las alertas de sin uso.

## Referencias

- `backend/src/services/permissions/permissionUsageTracker.ts`.
- `backend/src/platform/fastify/permissions/guard.ts` — único punto de registro.
- `specs/128-matriz-rbac-uso/`.
