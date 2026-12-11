# Spec 146: Bandeja de revisión del supervisor

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: ADR-0039/0040 (marcación sin fricción y motivos de revisión).

## Problema

Las anomalías quedan registradas con `reviewReason` (specs 141/142) y la pantalla de control horario ya filtra por ejes (spec 145), pero el supervisor no tiene un espacio de trabajo para revisarlas: hoy debe abrir el modal de anomalías del dashboard (solo snapshot ayer/hoy, sin agrupar) o ir a control horario y filtrar manualmente. Las virtuales sin marcaje y las físicas con motivo llegan mezcladas sin criterio de urgencia ni conteo por grupo.

## Alcance

Dentro:

- Nueva tab "Revisión" en el dashboard supervisor (`?tab=reviews`), lazy como el resto de tabs.
- Bandeja por período (rangos rápidos 7/30 días) alimentada por `GET /api/records?showAnomalies=true`, que incluye filas físicas y virtuales sin marcaje.
- Agrupación visible por motivo: `reviewReason` persistido, sin marcaje (virtual/`SinMarcajeTurnoAsignado`), anomalía manual y otros sin ejes, con conteo por grupo.
- Resolución individual reusando `AnomalyResolutionModal` y la mutación existente; "editar manualmente" navega a control horario con el período y `show=anomalies`.

Fuera (explícito):

- Resolución masiva o por lote.
- Cambios de backend o de contrato: se consume el listado actual con `showAnomalies`.
- Filtros por empleado/área dentro de la bandeja (alcance a una iteración posterior si se usa).
- Reemplazar el modal de anomalías del dashboard principal.

## Criterios de aceptación

- [x] AC1: La tab "Revisión" existe en el dashboard supervisor, es alcanzable por URL (`?tab=reviews`) y no rompe las tabs actuales.
- [x] AC2: La bandeja lista físicas y virtuales del período elegido agrupadas por motivo con conteos; una fila virtual `MISSING-*` cae en el grupo sin marcaje y una física con `reviewReason=BREAK_INCOMPLETE` en el suyo (unit del agrupador).
- [x] AC3: Abrir una fila muestra el modal de resolución existente; resolver una anomalía llama la mutación actual, cierra el modal y la lista se refresca (sin recargar la página).
- [x] AC4: "Editar manualmente" navega a `/time-control` con `startDate`, `endDate` y `show=anomalies` para el día del registro.
- [x] AC5: Estados de carga, error (con reintento) y vacío ("sin anomalías en el período") son visibles y accesibles por teclado/lectores.
- [x] AC6: Gates en verde: frontend `check`/`lint`, tests focalizados de grouping + tab, `spec:check` y preflight `--pr` según aplique.

## Restricciones

- Sin cambios de API ni de base de datos; rollback = revertir el commit (vuelve el comportamiento anterior).
- La tab sigue el patrón lazy existente (`withSupervisorDashboardLazy`) para no engordar el chunk inicial del dashboard.
- Sin `any` nuevo en `src/`; agrupación pura y testeable fuera del componente.

## Trazabilidad

- Tests que lo probarán: unit del agrupador (`reviewInboxGrouping`), test del componente/tab (grupos, modal, navegación) y tests de tabs del supervisor si existen.
- Docs a actualizar: ninguno fuera de esta spec; si el uso real pide filtros o masivo, se abrirán specs siguientes.
