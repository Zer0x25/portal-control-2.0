# Planificación y Turnos

Esta página resume patrones, asignaciones, plan mensual y calendario. El detalle canónico está en el flujo de [planificación mensual y turnos](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/planificacion-mensual-y-turnos.md).

## Piezas del dominio

| Pieza           | Modelo                       | Qué define                                                               |
| :-------------- | :--------------------------- | :----------------------------------------------------------------------- |
| Patrón de turno | `ShiftPattern`               | Ciclo de días, horarios diarios, color, horas máximas y feriados         |
| Asignación      | `AssignedShift`              | Empleado + patrón + fecha de inicio + fecha de fin (`null` = indefinida) |
| Plan mensual    | `MonthlyEmployeeStats` / API | Turnos y métricas del mes por empleado                                   |
| Permisos        | `LeaveRecord`                | Ausencias que interfieren con la planificación                           |
| Feriados        | `Holiday`                    | Días no laborables o con regla especial                                  |

### Patrón

- `cycleLengthDays` define el largo del ciclo (por ejemplo, 4x4 = 8 días).
- `dailySchedules` guarda el horario de cada día del ciclo, incluidos descansos y colación.
- `worksOnHolidays` indica si el patrón opera en feriados.
- `maxHoursPattern` permite fijar un tope de horas del patrón.
- `startDayOfWeek` ancla el ciclo a un día de la semana.
- Los patrones se pueden crear, editar, eliminar (soft delete) y cargar en lote.

### Asignación

- `startDate` es obligatoria; `endDate` nula significa asignación indefinida.
- Se guardan nombres denormalizados (`employeeName`, `shiftPatternName`) para evitar joins en listados.
- Una asignación indefinida se rota automáticamente al completar cada ciclo: se cierra con `endDate` y se crea la siguiente desde el día siguiente.
- La rotación corre cada 5 minutos, con lock distribuido, reintentos ante `P2028` y límite `SHIFT_ROTATION_MAX_PER_RUN`.

## Reglas de conflicto

Antes de crear o editar una asignación se valida:

1. Que no exista otra asignación superpuesta para el mismo empleado.
2. Que el patrón y sus horarios sean coherentes.
3. Que la duración del turno respete el máximo, **descontando colación**. Un turno 4x4 de 12 horas se valida por horas netas, no por el intervalo bruto.
4. Que un turno que no opera en feriados no se asigne sobre un feriado.
5. Que el lote completo sea válido; no se aceptan rebanadas parciales.

Los conflictos devuelven un mensaje accionable con empleado y fecha. La carga masiva es atómica: si un ítem falla, no se aplica el lote.

## Plan mensual

`POST /api/shifts/monthly-plan` permite generar el plan de un empleado para un mes:

- Reemplaza o recorta asignaciones que se superponen con el periodo.
- Respeta asignaciones existentes y permisos.
- Trabaja en `withDirectTransaction`.
- Sugiere un nombre de patrón con `GET /api/shifts/suggest-pattern-name`.
- Expone el plan con `GET /api/shifts/monthly-plan/:employeeId/:year/:month`.
- Valida conflictos antes de guardar con `POST /api/shifts/validate-conflicts`.

## Dónde se opera

| UI                    | Ruta                   | Roles                                                |
| :-------------------- | :--------------------- | :--------------------------------------------------- |
| Turnos teóricos       | `#/theoretical-shifts` | `Super_Administrador`, `Administrador`, `Supervisor` |
| Planificación mensual | `#/planning/monthly`   | `Super_Administrador`, `Administrador`, `Supervisor` |
| Calendario de turnos  | `#/shift-calendar`     | Todos los roles operativos, incluido `Usuario`       |

**Turnos teóricos** agrupa pestañas de patrones, asignaciones, permisos y feriados. **Planificación mensual** es el asistente que genera el mes. **Calendario** muestra el turno resultante por empleado y permite exportar a PDF.

## API principal

| Método | Endpoint                                            | Uso                         |
| :----- | :-------------------------------------------------- | :-------------------------- |
| GET    | `/api/shifts/patterns`                              | Listar patrones             |
| POST   | `/api/shifts/patterns`                              | Crear patrón                |
| POST   | `/api/shifts/patterns/bulk`                         | Crear patrones en lote      |
| PUT    | `/api/shifts/patterns/:id`                          | Editar patrón               |
| DELETE | `/api/shifts/patterns/:id`                          | Eliminar patrón             |
| GET    | `/api/shifts/assignments`                           | Listar asignaciones         |
| POST   | `/api/shifts/assignments`                           | Crear asignación            |
| POST   | `/api/shifts/assignments/bulk`                      | Crear asignaciones en lote  |
| PUT    | `/api/shifts/assignments/:id`                       | Editar asignación           |
| DELETE | `/api/shifts/assignments/:id`                       | Eliminar asignación         |
| GET    | `/api/shifts/schedule/*`                            | Matriz, empleado, mes o día |
| POST   | `/api/shifts/monthly-plan`                          | Generar plan mensual        |
| GET    | `/api/shifts/monthly-plan/:employeeId/:year/:month` | Consultar plan              |
| POST   | `/api/shifts/validate-conflicts`                    | Validar sin escribir        |

## Variables de rotación

| Variable                        | Uso                                           |
| :------------------------------ | :-------------------------------------------- |
| `DISABLE_SHIFT_ROTATION`        | Desactiva la rotación automática              |
| `SHIFT_ROTATION_MAX_PER_RUN`    | Asignaciones máximas por corrida (default 50) |
| `SHIFT_ROTATION_RETRY_COUNT`    | Reintentos por asignación                     |
| `SHIFT_ROTATION_RETRY_DELAY_MS` | Espera entre reintentos                       |
| `SHIFT_ROTATION_TX_MAX_WAIT_MS` | Espera máxima de transacción                  |
| `SHIFT_ROTATION_TX_TIMEOUT_MS`  | Timeout de transacción                        |
| `SHIFT_ROTATION_AUDIT_PER_ITEM` | Audita cada rotación (más volumen)            |

## Tareas frecuentes

1. **No aparece un turno en el calendario:** verificar asignación vigente, feriado y permiso.
2. **Conflicto al asignar:** revisar superposición y horas netas del patrón.
3. **La rotación no ocurrió:** confirmar que el ciclo se completó y que la rotación no está deshabilitada.
4. **Plan mensual pisa un turno:** revisar el recorte de asignaciones superpuestas antes de regenerar.
5. **Cambio de patrón:** editar el patrón no reescribe asignaciones históricas; crear una asignación nueva.

## Referencias

- [Flujo de planificación mensual y turnos](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/planificacion-mensual-y-turnos.md)
- [Flujo de permisos, ausencias y feriados](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/permisos-ausencias-y-feriados.md)
- [Operación de Tiempo](Operacion-de-Tiempo.md)
- [Personas, Permisos y Feriados](Personas-Permisos-y-Feriados.md)
