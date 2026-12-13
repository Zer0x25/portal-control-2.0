# KPIs, Reportes y Comunicaciones

Esta página reúne tableros, indicadores, reportes, correo, libro de novedades, medidores y comunicados. Los flujos canónicos son [tablero de KPIs](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/tablero-kpis-y-supervision.md), [libro, medidores y comunicaciones](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/libro-novedades-medidores-y-comunicaciones.md) y [configuración de correo y reportes](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/configuracion-correo-y-reportes-programados.md).

## Tableros

| UI                       | Ruta                     | Roles                                                   |
| :----------------------- | :----------------------- | :------------------------------------------------------ |
| Dashboard operativo      | `#/dashboard`            | `Reloj_Control`, `Super_Administrador`, `Administrador` |
| Dashboard de supervisión | `#/dashboard-supervisor` | `Supervisor`, `Super_Administrador`, `Administrador`    |

El dashboard operativo depende de `control_interno` habilitado en configuración. Muestra KPIs, planificación diaria, anomalías y accesos rápidos. El dashboard de supervisión está orientado a cobertura, asistencia y turnos, e incluye la **bandeja de revisión de anomalías** (`?tab=reviews`, spec 146: revisión por `reviewReason` con conteos por grupo, rangos 7/30 días) y la pestaña Analytics con los KPIs operativos (spec 147).

## KPIs

| Endpoint                         | Contenido                                   |
| :------------------------------- | :------------------------------------------ |
| `POST /api/kpis/summary`         | Resumen por rango, área, empleado o jornada |
| `POST /api/kpis/detailed-report` | Detalle compilado por día y empleado        |
| `GET /api/kpis/overview`         | Tarjetas agregadas del periodo              |
| `GET /api/kpis/anomalies`        | Anomalías de marcaje y asistencia           |
| `GET /api/kpis/daily-planning`   | Planificación del día                       |
| `POST /api/kpis/operational`     | Agregados operativos del periodo (spec 147) |

- Los cálculos usan la vista materializada `monthly_employee_kpis` y caché mensual en `MonthlyEmployeeStats`.
- `KpiSourceRevision` mantiene la revisión de las fuentes; la caché se invalida cuando cambia la revisión.
- La vista se refresca en el mantenimiento diario.
- Los indicadores incluyen horas trabajadas, atrasos, ausencias, cobertura y anomalías.
- La agregación es **por día** (spec 143, ADR-0041): en jornadas multi-tramo se suman los tramos reales, la pauta se cuenta una vez y el atraso se evalúa contra la primera entrada; la matview agrega primero por día y después por mes.
- Las exportaciones PDF/Excel usan los mismos filtros que la UI.

### KPIs operativos

`POST /api/kpis/operational` (spec 147) responde con los filtros KPI habituales (rango, área, empleado, jornada) y agrega: rechazos de marcación por motivo, jornadas abiertas sobre el umbral de auto-cierre, días multi-tramo, ausencias por tipo y conteos por `reviewReason`. La sección «KPIs operativos» vive en la pestaña Analytics del dashboard supervisor, con rangos rápidos de 7/30 días.

Cada rechazo de punch se registra como evento `PUNCH_REJECTED` en `audit_logs` (motivo, empleado, origen y tipo forzado en `details`); si la auditoría falla, la respuesta al trabajador no se bloquea. Filtrar por `action=PUNCH_REJECTED` en el panel de auditoría reconstruye el detalle.

## Reportes

### Reportes de turno

`ShiftReport` es el libro de novedades del turno:

| Campo                   | Detalle                                               |
| :---------------------- | :---------------------------------------------------- |
| `folio`                 | Identificador único                                   |
| `shiftName`             | Turno asociado                                        |
| `responsibleUser`       | Usuario responsable                                   |
| `startTime` / `endTime` | Inicio y cierre del turno                             |
| `status`                | `open` o cerrado                                      |
| `logEntries`            | Novedades del turno                                   |
| `supplierEntries`       | Visitas y proveedores (empresa, patente, pax, motivo) |

Endpoints: `GET/POST /api/shift-reports`, `GET/PUT /api/shift-reports/:id`, `GET /api/shift-reports/:id/attendance-novelties` y `GET /api/shift-reports/export/:id`.

### Exportaciones

| Formato | Endpoint / uso                                                                                       |
| :------ | :--------------------------------------------------------------------------------------------------- |
| PDF     | `GET /api/export/report-pdf`, `GET /api/export/shift-report-pdf/:id`, `GET /api/export/calendar-pdf` |
| Excel   | `GET /api/export/report-excel`                                                                       |
| CSV     | `GET /api/records/export`                                                                            |

Las exportaciones se ejecutan con streaming y neutralizan fórmulas. El presupuesto de 10 requests / 15 min por IP aplica a `/api/export/*`; las rutas de exportación de otros módulos quedan bajo el límite global.

## Reportes programados

`ScheduledReport` permite enviar reportes por correo con cron:

| Campo            | Detalle                                                                                                 |
| :--------------- | :------------------------------------------------------------------------------------------------------ |
| `reportType`     | `attendance_summary`, `overtime`, `anomalies`, `shift_coverage`, `calendar`, `detailed`, `shift_report` |
| `frequency`      | `daily`, `weekly`, `monthly`                                                                            |
| `cronExpression` | Cinco campos, horario de Chile                                                                          |
| `recipients`     | Uno o más correos válidos                                                                               |
| `filters`        | Rango, área, empleado, jornada, modo o `shiftReportId`                                                  |
| `isActive`       | Activa o pausa el envío                                                                                 |
| `nextRunAt`      | Próxima ejecución calculada                                                                             |

- El scheduler se inicializa al arrancar y reanuda los reportes activos.
- Cada ejecución se reclama con un `updateMany` condicionado para evitar duplicados entre instancias.
- `POST /api/scheduled-reports/:id/toggle` activa o pausa.
- Un reporte de turno exige `filters.shiftReportId`.

## Correo

| Endpoint                     | Uso                     |
| :--------------------------- | :---------------------- |
| `GET/POST /api/email/config` | Configuración SMTP      |
| `POST /api/email/verify`     | Verificar conexión SMTP |
| `POST /api/email/send-test`  | Enviar correo de prueba |
| `GET/POST /api/email/rules`  | Reglas de notificación  |

- `SMTP_CONFIG` y `EMAIL_NOTIFICATION_RULES` son claves protegidas: se administran por sus endpoints, no por `/api/configs/:key`.
- La configuración SMTP se enmascara al leerla.
- `SMTP_ALLOW_INSECURE_TLS=true` solo debe usarse en redes internas con certificados no confiables.

### Centro de correos y variables (UI)

Desde la spec 151, `#/configuration` separa las pestañas **Variables** y **Centro de correos (Email)**:

- El banner de estado SMTP distingue configurado / no configurado / error de conexión, con el CTA de arreglo contextual; el composer refleja el estado real y ya no ofrece un botón manual de verificación (el endpoint `POST /api/email/verify` sigue disponible).
- Las reglas de notificación tienen seguimiento de cambios sin guardar, errores inline por regla y confirmación al descartar; nada se auto-asigna en silencio. Los destinatarios se administran en Variables («Central de Alertas Email»), enlazado desde el propio centro.
- En Variables: validación inline junto al campo (vacío, duplicado, correo inválido, horas 1–168) y Enter para agregar; eliminar siempre visible (también en táctil) y elementos protegidos explicados; desactivar el Módulo Control Interno pide confirmación; los estados de carga no se pintan como listas vacías.

## Libro de novedades y notas

- `#/logbook` muestra reportes de turno, novedades y visitas/proveedores.
- Las notas rápidas (`QuickNote`) tienen contenido, autor, color, recordatorio y estado archivado.
- `hasUnreadNotes` es una señal global compartida por WebSocket y el widget de herramientas.
- Los cambios emiten `shiftReport:*` y `quickNote:*`.

## Medidores

- La configuración de medidores vive en `SystemConfig` bajo `meter_configs` y se edita desde la UI.
- `MeterReading` guarda `meterConfigId`, autor, valor, timestamp, recarga y notas.
- `GET /api/meters` lista lecturas con filtros por medidor, mes o rango.
- `POST /api/meters/bulk` registra varias lecturas en una sola operación.
- La UI `#/meter-readings` muestra historial, recargas y comparativas por medidor.

## Comunicados internos

- `#/communications` publica un comunicado interno en HTML.
- El contenido se guarda en `SystemConfig` bajo `communications_content`.
- Solo `Super_Administrador` puede editar; el resto de roles con acceso lo lee.
- El HTML se sanea con DOMPurify en la capa de orquestación antes de renderizarse.

## Tareas frecuentes

1. **KPIs desactualizados:** verificar la revisión de fuentes y refrescar la vista materializada.
2. **Reporte programado no llega:** revisar `isActive`, `nextRunAt`, credenciales SMTP y logs del scheduler.
3. **Correo de prueba falla:** validar host, puerto, TLS y credenciales en `/api/email/verify`.
4. **Medidor sin historial:** confirmar `meterConfigs` y que las lecturas usen el `meterConfigId` correcto.
5. **Comunicado no se ve:** verificar que el rol tenga acceso y que el HTML guardado no esté vacío.

## Referencias

- [Flujo de tablero de KPIs y supervisión](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/tablero-kpis-y-supervision.md)
- [Flujo de libro, medidores y comunicaciones](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/libro-novedades-medidores-y-comunicaciones.md)
- [Flujo de configuración de correo y reportes](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/configuracion-correo-y-reportes-programados.md)
- [Administración y Gobernanza](Administracion-y-Gobernanza.md)
