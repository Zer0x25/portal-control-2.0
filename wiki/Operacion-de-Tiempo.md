# Operación de Tiempo

Esta página cubre el ciclo de marcaje, asistencia, correcciones y cierre de jornada. El detalle canónico está en los flujos de [marcaje y kiosco](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/marcaje-kiosco.md), [portal del trabajador](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/portal-trabajador-y-correcciones.md) y [control horario](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/control-horario-y-asistencia.md).

## Entidades

| Entidad             | Rol                                                          |
| :------------------ | :----------------------------------------------------------- |
| `Employee`          | Persona, RUT, PIN de kiosco, área, cargo, jornada y estado   |
| `TimeRecord`        | Jornada diaria: entrada, colación, salida, estado y sellos   |
| `CorrectionRequest` | Solicitud de corrección de un campo, con motivo y resolución |

Un `TimeRecord` guarda también el turno planificado (`scheduledStartTime`, `scheduledEndTime`, `scheduledHours`, `scheduledColacionMinutes`, `shiftPatternName`) para comparar lo planificado con lo marcado.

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
- Si el empleado está en un permiso o ausencia vigente, el backend responde `ON_LEAVE` con mensaje accionable (400).
- No se aceptan fechas futuras en guardado, edición, lote, resolución de anomalías ni correcciones.
- El marcaje se serializa por empleado con `pg_advisory_xact_lock` para evitar dobles punches concurrentes.
- Cada mutación sella la cadena de integridad del registro.

## Estados de la jornada

| Estado                                              | Significado                                             |
| :-------------------------------------------------- | :------------------------------------------------------ |
| `Laborando`                                         | Entrada registrada, jornada abierta                     |
| `Completado`                                        | Jornada cerrada con entrada y salida                    |
| `Ausente`                                           | Sin marcaje o ausencia declarada                        |
| `AnomaliaManual`                                    | Requiere revisión; incluye cierres automáticos por 14 h |
| `SinMarcajeTurnoAsignado`                           | Tenía turno asignado y no marcó                         |
| `Feriado`                                           | Día feriado                                             |
| `Vacaciones`, `Licencia Médica`, `Permiso Especial` | Estado heredado del permiso vigente                     |

Los indicadores de atraso, salida anticipada y horas trabajadas se calculan contra el turno planificado y se exponen en `GET /api/records/indicators` y en los KPIs.

## Cierre automático

- Un job corre cada 5 minutos y busca jornadas abiertas con más de **14 horas** desde la entrada.
- El registro pasa a `AnomaliaManual` con justificación `AUTO_CLOSE_EXCEEDED_14H`.
- El cierre se ejecuta bajo lock por empleado dentro de `withDirectTransaction`.
- También se sella la integridad y se emite auditoría `SYSTEM`.
- El umbral es fijo; no se configura por variable de entorno.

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
- `GET /api/corrections/:id/history` devuelve el historial; `GET /api/corrections/stats` alimenta el panel.

## Dónde se opera

| UI                    | Ruta               | Roles                                                                                 |
| :-------------------- | :----------------- | :------------------------------------------------------------------------------------ |
| Kiosco                | `#/kiosk`          | Público con PIN de empleado                                                           |
| Portal del trabajador | `#/worker-portal`  | `Usuario`                                                                             |
| Control horario       | `#/time-control`   | `Reloj_Control`, `Supervisor`, `Administrador`, `Super_Administrador`, `Fiscalizador` |
| Calendario de turnos  | `#/shift-calendar` | Todos los roles operativos                                                            |

En control horario se pueden guardar y editar jornadas, cargar lotes, eliminar registros, resolver anomalías, ver asistencia diaria, exportar y verificar integridad.

## Tareas frecuentes

1. **Empleado no puede marcar:** verificar estado, PIN, bloqueo y permiso vigente.
2. **Jornada quedó abierta:** revisar si superó 14 h; si no, corregir entrada/salida.
3. **Registro en `AnomaliaManual`:** revisar la justificación y resolver con `POST /api/records/:id/resolve-anomaly`.
4. **Corrección pendiente:** aprobar o rechazar con motivo; el historial queda auditado.
5. **Día feriado:** confirmar que el turno tenga `worksOnHolidays` o que el feriado esté cargado.

## Exportaciones

- `GET /api/records/export` genera CSV, Excel, JSON o XML con columnas de jornada, turno y estado.
- La exportación usa streaming y neutraliza los valores que empiezan con `=`, `+`, `-` o `@` para evitar inyección de fórmulas.
- El presupuesto específico de 10 requests / 15 min aplica a `/api/export/*`; esta ruta queda bajo el límite global.

## Referencias

- [Regla de punch y asistencia](https://github.com/Zer0x25/portal-control-2.0/blob/main/.agents/rules/attendance-punch.md)
- [Flujo de marcaje y kiosco](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/marcaje-kiosco.md)
- [Flujo del portal del trabajador y correcciones](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/portal-trabajador-y-correcciones.md)
- [Flujo de control horario y asistencia](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/control-horario-y-asistencia.md)
- [Datos y Migraciones](Datos-y-Migraciones.md)
