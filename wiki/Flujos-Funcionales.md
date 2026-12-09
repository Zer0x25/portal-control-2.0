# Flujos Funcionales

El inventario canónico vive en [`docs/flows/`](https://github.com/Zer0x25/portal-control-2.0/tree/main/docs/flows). Cada flujo documenta módulo, puntos de entrada, estado de sincronización y deudas abiertas.

| Flujo                                                                                                                                                                | Módulo                                                             | UI principal                                                     |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :--------------------------------------------------------------- |
| [`autenticacion-y-mfa`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/autenticacion-y-mfa.md)                                                   | `auth`                                                             | Login, MFA, cambio forzado de contraseña                         |
| [`marcaje-kiosco`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/marcaje-kiosco.md)                                                             | `kiosk` / `records` / `auth`                                       | `#/kiosk`                                                        |
| [`portal-trabajador-y-correcciones`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/portal-trabajador-y-correcciones.md)                         | `worker-portal` / `corrections`                                    | `#/worker-portal`, `#/shift-calendar`                            |
| [`control-horario-y-asistencia`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/control-horario-y-asistencia.md)                                 | `time-control` / `records` / `corrections`                         | `#/time-control`                                                 |
| [`planificacion-mensual-y-turnos`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/planificacion-mensual-y-turnos.md)                             | `planning` / `theoretical-shifts` / `shift-calendar` / `shifts`    | `#/theoretical-shifts`, `#/planning/monthly`, `#/shift-calendar` |
| [`permisos-ausencias-y-feriados`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/permisos-ausencias-y-feriados.md)                               | `leaves` / `holidays`                                              | `#/theoretical-shifts` (pestañas `leaves`, `holidays`)           |
| [`gestion-personal-y-usuarios`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gestion-personal-y-usuarios.md)                                   | `personnel-management` / `employees` / `users`                     | `#/personnel-management`                                         |
| [`tablero-kpis-y-supervision`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/tablero-kpis-y-supervision.md)                                     | `dashboard` / `supervisor-dashboard` / `kpis` / `importExport`     | `#/dashboard`, `#/dashboard-supervisor`                          |
| [`libro-novedades-medidores-y-comunicaciones`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/libro-novedades-medidores-y-comunicaciones.md)     | `logbook` / `meters` / `communications` / `shiftReports` / `notes` | `#/logbook`, `#/meter-readings`, `#/communications`              |
| [`configuracion-correo-y-reportes-programados`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/configuracion-correo-y-reportes-programados.md)   | `configuration` / `configs` / `emailReports` / `importExport`      | `#/configuration`                                                |
| [`gobernanza-auditoria-mantenimiento-y-seeding`](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gobernanza-auditoria-mantenimiento-y-seeding.md) | `governance` / `audit` / `admin` / `maintenance`                   | `#/admin/governance`                                             |

## Cómo leer un flujo

Cada documento de `docs/flows/` incluye:

- **Puntos de entrada UI/API:** rutas y endpoints que participan.
- **Estado:** `SINCRONIZADO_Y_VERIFICADO` cuando la documentación coincide con el código.
- **Bugs y dudas abiertas:** contadores que deben quedar en cero antes de cerrar un flujo.
- **Última actualización:** fecha de la última revisión.

## Reglas de mantenimiento

- Un cambio de comportamiento en un módulo actualiza su flujo en el mismo PR.
- Un bug abierto se registra en el flujo y se enlaza al issue/PR.
- Si un flujo cambia de estado, se actualiza `docs/flows/_index.md`.
- La wiki no duplica el detalle: enlaza al documento canónico.
