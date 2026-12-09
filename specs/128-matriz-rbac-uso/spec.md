# Spec 128: Analítica de uso de permisos para revisiones periódicas (P2)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-09
- ADR relacionado: ADR-0037 (persistencia del uso de permisos)

## Problema

La matriz RBAC (specs 124–127) permite editar quién tiene cada permiso, pero
nada evidencia qué permisos se ejercen realmente: las revisiones de acceso
periódicas (buena práctica IAM) no tienen base para detectar permisos
concedidos pero nunca usados, candidatos a retirar por mínimo privilegio.

## Alcance

Dentro:

- **Registro en el guard**: cada autorización exitosa de `requirePermission`
  / `requireAnyPermission` registra el uso de los permisos satisfechos
  (en `requireAnyPermission`, los que el sujeto efectivamente posee). Las
  rutas con `conditionalPermission` no registran (decide el handler).
- **Persistencia amortiguada**: acumulador en memoria volatile por proceso
  que vuelca a una tabla `permission_usage` (`permission_key` única,
  `last_used_at`, `use_count`) a lo sumo cada 60 s (configurable con
  `PERMISSION_USAGE_FLUSH_MS`) y al cerrar la app. Nunca una escritura por
  request.
- **Exposición en la matriz**: cada permiso del payload
  `GET /api/admin/permissions/matrix` lleva `usage: { lastUsedAt, useCount }`.
- **UI**: en la fila del permiso, badge «Sin uso hace Xd» cuando el último
  uso supera 90 días (o nunca hubo registro, con texto «Sin uso registrado»),
  y línea secundaria «Último uso: … · N veces»; filtro «Sin uso (+90d)». Los
  permisos de categoría `pages` se excluyen de la alerta: gobiernan la UI y
  nunca pasan por el guard de API.
- **CSV**:columnas `last_used_at` y `use_count` en el export de la spec 127.

Fuera (explícito):

- Uso por usuario o por rol (la analítica es por permiso, suficiente para
  revisiones de la matriz).
- Alertas/reportes automáticos ni caducidad de asignaciones: la decisión de
  retirar sigue siendo humana en la pantalla de permisos.
- Instrumentar rutas sin guard de permiso (públicas/solo autenticado).

## Criterios de aceptación

- [ ] AC1: Tras autorizar una ruta con `requirePermission("records.read")`,
      el uso del permiso queda registrado (buffer y, tras el flush, fila en
      `permission_usage` con `useCount` acumulado).
- [ ] AC2: Un flush fallido no pierde el buffer ni rompe requests: el
      acumulador restaura las entradas y el guard jamás espera a la BD.
- [ ] AC3: `GET /api/admin/permissions/matrix` expone `usage` por permiso
      (último uso ISO o `null`, conteo) tanto en modo BD como en el fallback de
      código.
- [ ] AC4: Un permiso (no-`pages`) con último uso >90 días o sin registro
      muestra el badge de sin uso; uno usado recientemente no. Los `pages.*`
      nunca muestran la alerta.
- [ ] AC5: El filtro «Sin uso (+90d)» conserva exactamente los permisos con
      badge (AC4).
- [ ] AC6: El CSV suma `last_used_at` y `use_count` por fila.
- [ ] AC7: La migración es aditiva (tabla nueva) y `docs:generate` +
      `sdk:generate` + `check:sdk` quedan en verde.

## Restricciones

Constitución I–V; ADR-0037. Migración solo aditiva (sin tocar tablas
existentes). El tracker nunca bloquea ni falla una request (Sentinel: la
analítica jamás tumba la autorización). Rollback: revertir el PR y retirar
la tabla con una migración posterior si se desea; el código tolera ausencia
de filas.

## Trazabilidad

- Tests: tracker (buffer/flush/restauración), guard (registro), servicio de
  matriz (payload con usage), controlador frontend (badge, filtro, CSV).
- Docs: ADR-0037, flujo de gobernanza §5 y wiki.
