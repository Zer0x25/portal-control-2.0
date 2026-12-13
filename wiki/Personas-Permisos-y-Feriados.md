# Personas, Permisos y Feriados

Esta página cubre altas y mantención de personas, cuentas de acceso, permisos, ausencias y feriados. El detalle canónico está en los flujos de [gestión de personal](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gestion-personal-y-usuarios.md) y [permisos, ausencias y feriados](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/permisos-ausencias-y-feriados.md).

## Personas y cuentas

| Entidad    | Qué representa                                                      |
| :--------- | :------------------------------------------------------------------ |
| `Employee` | Persona operativa: RUT, nombre, área, cargo, jornada, PIN y estado  |
| `User`     | Cuenta de acceso: username, rol, hash de contraseña, MFA y sesiones |

- Un `User` puede estar vinculado a un `Employee` por `employeeId` (único).
- No todo empleado tiene usuario: el kiosco usa el PIN del empleado.
- `EmployeeStatus` es `Activo` o `Archivado`; un empleado archivado no puede marcar.
- El PIN se guarda con bcrypt y se bloquea tras 5 intentos inválidos.

## Gestión de personal

La UI principal es `#/personnel-management`, con pestañas de empleados y usuarios. Las rutas antiguas redirigen:

- `#/user-management` → `#/personnel-management?tab=users`
- `#/employee-management` → `#/personnel-management?tab=employees`

Roles con acceso: `Super_Administrador`, `Administrador`, `Supervisor` y `Reloj_Control`. La lectura de usuarios también está disponible para `Administrador`; las mutaciones de usuarios son de administración.

### Empleados

| Acción               | Endpoint                              |
| :------------------- | :------------------------------------ |
| Listar / buscar      | `GET /api/employees`                  |
| Crear                | `POST /api/employees`                 |
| Crear en lote        | `POST /api/employees/bulk`            |
| Editar               | `PUT /api/employees/:id`              |
| Exportar             | `GET /api/employees/export`           |
| Opciones de marcaje  | `GET /api/employees/clocking-options` |
| Listado de kiosco    | `GET /api/employees/kiosk`            |
| Importar desde Excel | `POST /api/import/preview`            |

La importación valida el mapeo de columnas, tipos y duplicados antes de escribir. Los RUT son únicos.

### Usuarios

- `GET /api/users` lista cuentas; `POST`, `PUT` y `DELETE` administran altas, cambios y bajas.
- Un `Administrador` no puede crear ni asignar `Super_Administrador`.
- Los cambios de rol y las bajas invalidan sesiones cuando corresponde.
- El cambio de contraseña puede exigir cambio forzado en el próximo login.
- `POST /api/admin/reset-password` permite un reset administrativo auditado.

## Permisos y ausencias

`LeaveRecord` tiene:

| Campo        | Detalle                                              |
| :----------- | :--------------------------------------------------- |
| `employeeId` | Persona ausente                                      |
| `type`       | `Vacaciones`, `Licencia Médica` o `Permiso Especial` |
| `startDate`  | Fecha inicial (formato de negocio `YYYY-MM-DD`)      |
| `endDate`    | Fecha final                                          |
| `notes`      | Observaciones opcionales                             |

Reglas:

- No se permiten traslapes para el mismo empleado.
- Las fechas deben ser válidas y ordenadas; no se aceptan rangos invertidos.
- Al crear o extender un permiso se ajustan los registros de tiempo del periodo y se marcan con el tipo de permiso.
- Solo las ausencias de día completo bloquean el marcaje con `ON_LEAVE`: Licencia Médica, Vacaciones y Día Libre. Un Permiso Especial vigente (incluso de día completo) o un Feriado no impiden marcar; el punch procede y queda auditado (spec 142, ADR-0040).
- La eliminación es soft delete y conserva historial.
- Los cambios se auditan y emiten `leave:updated` por Socket.IO.

Endpoints: `GET/POST /api/leaves` y `DELETE /api/leaves/:id`.

## Feriados

`Holiday` contiene fecha única, nombre, tipo (`Nacional`, `Regional`, `Específico`) y si es renunciable.

| Acción         | Endpoint                                      |
| :------------- | :-------------------------------------------- |
| Listar         | `GET /api/holidays`                           |
| Crear / editar | `POST /api/holidays`, `PUT /api/holidays/:id` |
| Carga masiva   | `POST /api/holidays/bulk`                     |
| Sincronizar    | `POST /api/holidays/sync`                     |
| Eliminar       | `DELETE /api/holidays/:id`                    |

- La sincronización consulta un proveedor externo con timeout de 5 segundos.
- El job de mantenimiento sincroniza el año en curso si está habilitado.
- `DISABLE_HOLIDAY_AUTOSYNC=true` pausa la sincronización automática en desarrollo.
- Los feriados afectan la planificación: un patrón sin `worksOnHolidays` no debe asignarse sobre un feriado.
- Los cambios emiten `holiday:updated`.

## Dónde se opera

| UI              | Ruta                     | Roles                                                                 |
| :-------------- | :----------------------- | :-------------------------------------------------------------------- |
| Personal        | `#/personnel-management` | `Super_Administrador`, `Administrador`, `Supervisor`, `Reloj_Control` |
| Turnos teóricos | `#/theoretical-shifts`   | `Super_Administrador`, `Administrador`, `Supervisor`                  |

En **Turnos teóricos** están las pestañas `leaves` y `holidays` para operar permisos y feriados.

## Tareas frecuentes

1. **Empleado sin acceso:** verificar si tiene `User`, rol activo y contraseña vigente.
2. **No aparece en kiosco:** confirmar estado `Activo`, PIN y que `GET /api/employees/kiosk` lo incluya.
3. **Permiso rechazado por traslape:** revisar el rango existente y ajustar fechas.
4. **Feriado faltante:** ejecutar sincronización o cargarlo manualmente.
5. **Usuario con rol incorrecto:** cambiarlo desde personal; revisar sesiones activas.

## Referencias

- [Flujo de gestión de personal y usuarios](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/gestion-personal-y-usuarios.md)
- [Flujo de permisos, ausencias y feriados](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/permisos-ausencias-y-feriados.md)
- [Autenticación y Seguridad](Autenticacion-y-Seguridad.md)
- [Planificación y Turnos](Planificacion-y-Turnos.md)
