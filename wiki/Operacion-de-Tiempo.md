# Operación de Tiempo

Esta página cubre el ciclo de marcaje, asistencia, correcciones y cierre de jornada. El detalle canónico está en los flujos de [marcaje y kiosco](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/marcaje-kiosco.md), [portal del trabajador](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/portal-trabajador-y-correcciones.md) y [control horario](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/control-horario-y-asistencia.md).

## Entidades

| Entidad             | Rol                                                                             |
| :------------------ | :------------------------------------------------------------------------------ |
| `Employee`          | Persona, RUT, PIN de kiosco, área, cargo, jornada y estado                      |
| `TimeRecord`        | Una fila por tramo de jornada: entrada, colación, salida, ejes del día y sellos |
| `CorrectionRequest` | Solicitud de corrección de un campo, con motivo y resolución                    |

Un `TimeRecord` guarda también el turno planificado (`scheduledStartTime`, `scheduledEndTime`, `scheduledHours`, `scheduledColacionMinutes`, `shiftPatternName`) para comparar lo planificado con lo marcado. Desde la simplificación de estados (specs 129–134, ADR-0038) el estado del día no es un único campo `status`: son ejes persistidos (`phase`, `absenceKind`, `reviewReason`, `resolvedBy`, `resolvedAt`, `resolution`) y puede haber más de un tramo por empleado y día.

## Marcaje

`POST /api/records/punch` acepta:

| Campo                    | Uso                                                             |
| :----------------------- | :-------------------------------------------------------------- |
| `employeeId`             | Empleado que marca                                              |
| `forcedType`             | `entrada`, `salida`, `inicioColacion`, `finColacion` (opcional) |
| `timestamp`              | Marca temporal; por defecto, ahora                              |
| `latitude` / `longitude` | Geolocalización opcional                                        |
| `source`                 | Origen del marcaje (kiosco, autoservicio, etc.)                 |

Reglas de negocio:

- Un empleado `Archivado` o inactivo no puede marcar.
- `ON_LEAVE` (400) aplica solo a ausencias de día completo: Licencia Médica, Vacaciones o Día Libre vigentes. Un Permiso Especial o un Feriado **no bloquean** el marcaje (spec 142, ADR-0040).
- La anomalía es una marca para revisión, nunca una compuerta (spec 141, ADR-0039): con la jornada cerrada o anómala, una nueva entrada crea un registro nuevo —un segundo tramo del día— sin reescribir la fila anterior. La fila abierta sobre la que opera cada acción es la jornada abierta real (de hoy, de ayer en turno nocturno o en anomalía abierta sin salida); las tres superficies (kiosco, panel del operador y portal del trabajador) habilitan «Fin Jornada» desde esa fila (intent explícito, specs 142–143).
- Salir con la colación incompleta **nunca se bloquea por tiempo transcurrido** (sin umbral de 60 minutos): la salida se registra y solo va a revisión con `reviewReason=BREAK_INCOMPLETE` cuando no hay pauta en el snapshot (spec 142).
- No se aceptan fechas futuras en guardado, edición, lote, resolución de anomalías ni correcciones.
- El marcaje se serializa por empleado con `pg_advisory_xact_lock` para evitar dobles punches concurrentes.
- Cada mutación sella la cadena de integridad del registro.

## Ejes del estado del día

La verdad del día son tres ejes persistidos más la resolución, derivados por una única fuente de dominio (`backend/src/domain/dayState.ts`, ADR-0038). El antiguo `status` sobrevive solo como campo derivado de lectura para consumidores legacy; ningún servicio redefine listas de estados.

| Eje            | Valores                                                                                        | Significado                                                                 |
| :------------- | :--------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| `phase`        | `Laborando`, `Completado`, `AnomaliaManual`                                                    | Fase del ciclo de marcaje del tramo; `Colacion` se deriva de los timestamps |
| `absenceKind`  | `Vacaciones`, `LicenciaMedica`, `PermisoEspecial`, `Feriado`, `DiaLibre` (valores persistidos) | Día no trabajado justificado o de planificación, sin marcajes               |
| `reviewReason` | `EXCEEDED_12H`, `EXCEEDED_14H`, `BREAK_INCOMPLETE`, `MISSING_EXIT`, `MISSING_ENTRY`            | Por qué la jornada quedó marcada para revisión (solo aplica en anomalía)    |
| `resolved*`    | `resolvedBy`, `resolvedAt`, `resolution`                                                       | Quién resolvió la revisión, cuándo y cómo                                   |

- Los ejes viajan declarados en `AttendanceRecordResponse` (spec 134) y los listados y exportaciones de records se filtran por ellos (`phase`, `absenceKind`, `reviewReason`), no por el `status` legacy (spec 145). La ausencia se deriva como resultado —sin marcaje y sin turno, o con turno asignado y sin marcar—, no como fase.
- **Días multi-tramo** (spec 143, ADR-0041): la agregación diaria suma las horas reales de todos los tramos, cuenta la pauta una sola vez, evalúa el atraso solo contra la **primera entrada** del día y resuelve los ejes por prioridad `Laborando > AnomaliaManual > Completado`; la ausencia solo cuenta cuando no hubo ningún punch ese día. Cada tramo sigue visible como fila propia en listados y exportaciones.
- Los indicadores de atraso, salida anticipada y horas trabajadas se calculan contra el turno planificado y se exponen en `GET /api/records/indicators` y en los KPIs.

## Cierre automático

- Un job corre cada 5 minutos y busca jornadas abiertas sobre el umbral calculado **contra la pauta del turno**: `max(14, scheduledHours + 4)`; sin pauta se conserva el default histórico de 14 h. El mismo criterio rige la marca de anomalía por exceso: `max(12, scheduledHours + 2)` (spec 141, ADR-0039; helper `autoCloseThresholdHours` en `attendanceRules.ts`).
- El registro pasa a `AnomaliaManual` con justificación `AUTO_CLOSE_EXCEEDED_14H`.
- El auto-cierre nunca muta jornadas de un periodo bloqueado por el cierre contable (corte efectivo, specs 149–150): el cron salta las candidatas bajo el corte y el punch descarta la jornada bloqueada sin escribirla.
- El cierre se ejecuta bajo lock por empleado dentro de `withDirectTransaction`.
- También se sella la integridad y se emite auditoría `SYSTEM`.

## Correcciones

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> approved: aprobada
  pending --> rejected: rechazada
  approved --> [*]
  rejected --> [*]
```

- `POST /api/corrections` crea una solicitud `pending` para `entrada`, `inicioColacion`, `finColacion` o `salida`.
- `requestedValue` debe ser una fecha ISO con offset y no puede estar en el futuro.
- Los adjuntos están deshabilitados; enviarlos produce un error de validación.
- `PATCH /api/corrections/:id/status` aprueba o rechaza. El rechazo exige `rejectionReason`.
- Al aprobar, el registro se actualiza en transacción directa, se sella la integridad y se audita.
- Sobre un periodo cerrado contablemente, aprobar responde `RECORD_LOCKED`: el listado anota `timeRecordDate` e `isRecordLocked` por solicitud y la UI no ofrece Aprobar en esos casos. Al ejecutarse el cierre contable automático, las solicitudes `pending` del periodo se **expiran atómicamente** (quedan `rejected` con motivo de cierre contable y auditoría por solicitud) en vez de quedar atrapadas (specs 149–150).
- `GET /api/corrections/:id/history` devuelve el historial; `GET /api/corrections/stats` alimenta el panel.

## Dónde se opera

| UI                    | Ruta               | Roles                                                                                 |
| :-------------------- | :----------------- | :------------------------------------------------------------------------------------ |
| Kiosco                | `#/kiosk`          | Público con PIN de empleado                                                           |
| Portal del trabajador | `#/worker-portal`  | `Usuario`                                                                             |
| Control horario       | `#/time-control`   | `Reloj_Control`, `Supervisor`, `Administrador`, `Super_Administrador`, `Fiscalizador` |
| Calendario de turnos  | `#/shift-calendar` | Todos los roles operativos                                                            |

En control horario se pueden guardar y editar jornadas, cargar lotes, eliminar registros, resolver anomalías, ver asistencia diaria, exportar y verificar integridad. Los filtros de records son por ejes (Fase, Tipo de ausencia y Motivo de revisión).

El supervisor tiene además la **bandeja de revisión de anomalías** en el dashboard de supervisión (`#/dashboard-supervisor?tab=reviews`, spec 146): filas físicas y virtuales sin marcaje agrupadas por `reviewReason` con conteos por grupo y rangos rápidos de 7/30 días, resolviendo con el modal de anomalías existente. El portal del trabajador explica cada día en lenguaje simple (`explainDayState`, derivado cliente de los ejes y su resolución; spec 148).

## Tareas frecuentes

1. **Empleado no puede marcar:** verificar estado, PIN, bloqueo y permiso vigente.
2. **Jornada quedó abierta:** revisar si superó el umbral por pauta (`max(14, pauta+4)`); si no, corregir entrada/salida o cerrarla desde cualquier superficie con la fila abierta.
3. **Registro en `AnomaliaManual`:** revisar la justificación y resolver con `POST /api/records/:id/resolve-anomaly`.
4. **Corrección pendiente:** aprobar o rechazar con motivo; el historial queda auditado.
5. **Día feriado:** confirmar que el turno tenga `worksOnHolidays` o que el feriado esté cargado.

## Exportaciones

- `GET /api/records/export` genera CSV, Excel, JSON o XML con columnas de jornada, turno, ejes del día y `employeeRut` (declarado en el contrato OpenAPI/SDK desde la spec 145).
- La exportación usa streaming y neutraliza los valores que empiezan con `=`, `+`, `-` o `@` para evitar inyección de fórmulas.
- El presupuesto específico de 10 requests / 15 min aplica a `/api/export/*`; esta ruta queda bajo el límite global.

## Referencias

- [Regla de punch y asistencia](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/rules/attendance-punch.md)
- [ADR-0038: simplificación de estados a ejes](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0038-simplificacion-estados-registros.md), [ADR-0039](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0039-marcacion-sin-friccion.md) y [ADR-0040](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0040-marcacion-sin-friccion-fase-b.md) (marcación sin fricción), [ADR-0041](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0041-marcacion-multitramo-fase-c.md) (agregación multi-tramo)
- [Flujo de marcaje y kiosco](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/marcaje-kiosco.md)
- [Flujo del portal del trabajador y correcciones](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/portal-trabajador-y-correcciones.md)
- [Flujo de control horario y asistencia](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/control-horario-y-asistencia.md)
- [Datos y Migraciones](Datos-y-Migraciones.md)
