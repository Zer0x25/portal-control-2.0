# Spec 147: KPIs operativos

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: ninguno (sin migración; reusar `audit_logs`).

## Problema

La operación de marcación no tiene indicadores propios: no se sabe cuántas marcaciones se rechazan ni por qué (los errores de punch hoy solo se mapean a HTTP), cuántas jornadas siguen abiertas por sobre el umbral, cuántos días tienen más de un tramo (multi-tramo de la spec 143), ni cómo se distribuyen las ausencias y los motivos de revisión en el período.

## Alcance

Dentro:

- Registrar los rechazos de marcación como eventos `PUNCH_REJECTED` en `audit_logs` (motivo, empleado, origen y tipo forzado en `details`), sin bloquear la respuesta si la auditoría falla.
- Endpoint de agregados operativos por período (`POST /api/kpis/operational`) con los filtros KPI existentes: rechazos por motivo, jornadas abiertas sobre 14 h, días multi-tramo, ausencias por tipo y conteos por `reviewReason`.
- Sección "KPIs operativos" en la tab Analytics del dashboard supervisor, con rangos rápidos 7/30 días.

Fuera (explícito):

- Tabla dedicada de rechazos o migración de esquema.
- Alertas en tiempo real o umbrales configurables por cliente.
- KPIs de nómina/costo y cualquier cambio a la semántica de marcación.

## Criterios de aceptación

- [x] AC1: Un punch rechazado por un motivo de negocio conocido (p. ej. `ON_LEAVE`, `PUNCH_COOLDOWN`) genera exactamente un evento `PUNCH_REJECTED` en `audit_logs` con ese motivo y el empleado resuelto; un punch exitoso no genera ninguno.
- [x] AC2: `POST /api/kpis/operational` responde, para el período pedido, el conteo de rechazos por motivo, las jornadas abiertas sobre 14 h (conteo y ejemplos con horas abiertas), los días multi-tramo, las ausencias por tipo y los conteos por `reviewReason`.
- [x] AC3: La sección en Analytics muestra los cinco indicadores con rangos 7/30 días, cargando/error/vacío según corresponda, sin pedir datos fuera del período elegido.
- [x] AC4: El contrato del endpoint está declarado en OpenAPI y conforma en runtime (test de integración con filas sembradas: un día multi-tramo, una ausencia de vacaciones, una abierta excedida y rechazos sembrados en auditoría).
- [x] AC5: Gates en verde: backend `check` + tests focalizados, frontend `check`/`lint` + tests focalizados, `check:sdk` si cambia el contrato, `spec:check` y preflight `--pr`.

## Restricciones

- Sin migración: reutiliza `audit_logs` (`action`/`category` libres, `details` JSON).
- Agregación batch: una query de records del período + una de auditoría; prohibido N+1 por empleado.
- La auditoría de rechazo nunca debe cambiar la respuesta del punch (se registra y luego se lanza el error de negocio como hoy).
- Rollback: revertir el commit; los eventos ya escritos quedan en `audit_logs` sin efecto.

## Trazabilidad

- Tests que lo probarán: unit del flujo de punch (auditoría al rechazar), integración `kpis` (endpoint con datos sembrados) y test del panel en Analytics.
- Docs a actualizar: OpenAPI/SDK generados por el contrato nuevo.
