# Spec 150: Locks Periodo Cerrado Hardening

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-12
- ADR relacionado: N/A

## Problema

Auditoría de los locks contables (dic-2026): el núcleo es correcto (correcciones y
bulk serializan con advisory lock + re-chequeo dentro de la tx; el lock rolling pone
piso), pero hay escrituras que mutan períodos cerrados saltándose el invariante:

- `TimeRecordService.resolveAnomaly` no chequea lock en ninguna capa.
- `saveRecord` chequea el lock fuera de la tx (TOCTOU contra el cierre automático).
- El auto-cierre de turnos (cron y punch) muta jornadas viejas sin chequeo de lock, y
  el cron usa 14 h fijas mientras el punch tolera pauta+4 h.

Además hay fricción: la fecha configurada (`accounting_lock_date`) puede ir un mes
detrás del corte rolling efectivo y la UI la muestra como si fuera el corte real; el
cierre automático solo corre el día 1 (si el servidor cae ese día, el config queda un
mes atrás) y calcula el candidato con fecha local del servidor en vez de Chile; la
validación del cierre automático corre dentro del advisory lock y bloquea escritores
durante minutos; el lock puede retroceder por configuración manual sin guard; y el
listado de correcciones no indica qué solicitudes están en período cerrado, así que
Aprobar falla con un 403 opaco hasta el barrido diario.

## Alcance

Dentro:

- `resolveAnomaly`: advisory contable + re-chequeo `isRecordLocked` dentro de la tx;
  en período cerrado no muta nada y responde 403 `RECORD_LOCKED` vía flows.
- `saveRecord`: advisory contable + re-chequeo dentro de la tx (mismo patrón que bulk).
- Auto-cierre de turnos: nunca muta jornadas en período bloqueado (cron salta candidatas
  bajo el corte efectivo computado una sola vez; punch descarta la jornada bloqueada
  sin escribirla). El cron usa el umbral por pauta `autoCloseThresholdHours` con lookup
  batch por matriz de calendario, igual que el punch.
- Corte efectivo expuesto: `GET /api/configs/accounting_lock_date` retorna
  `max(lock configurado, corte rolling)`; el lock inicial del seeder se alinea al corte
  rolling (fin del mes `n-2`).
- Cierre automático diario e idempotente: `auditClosureHealth` lo intenta todos los
  días (ya es no-op si el candidato no avanza) y el candidato se calcula con fecha de
  Chile, igual que el rolling.
- Validación del cierre automático fuera del advisory lock (solo afecta la etiqueta
  de auditoría); el barrido y el avance del lock siguen atómicos adentro. El cierre
  manual conserva la validación adentro de la tx (es autoritativa).
- El lock manual no puede retroceder ni limpiarse una vez fijado (400); la
  reinicialización solo ocurre por reset de mantención de la DB.
- Listado de correcciones anota `timeRecordDate` e `isRecordLocked` (batch, un corte
  por request) y la UI de solicitudes deshabilita Aprobar en períodos cerrados.

Fuera (explícito):

- Reapertura/break-glass de períodos: no se crea ningún mecanismo; la inmutabilidad se
  mantiene (la expiración de la spec 149 es la salida).
- Escrituras del seeder de jornadas históricas: siguen directas por diseño (solo dev);
  las correcciones sembradas ya respetan el corte efectivo (spec 149).
- Cambiar la semántica del cierre manual bloqueante por anomalías/pendientes.

## Criterios de aceptación

- [ ] AC1: Resolver una anomalía en período cerrado devuelve 403 y no muta la jornada
      ni crea filas (incluido el caso virtual `MISSING-...`).
- [ ] AC2: Si el lock avanza entre el pre-chequeo HTTP y la tx de `saveRecord`, la
      escritura se rechaza 403 sin persistir (patrón del test de bulk existente).
- [ ] AC3: Una jornada `Laborando` vencida bajo el corte efectivo no es auto-cerrada
      ni por cron ni por punch; una fuera del corte con pauta de 12 h no se cierra a
      las 15 h pero sí al superar pauta+4 (16 h).
- [ ] AC4: Con lock configurado `2026-09-30` en diciembre, `GET accounting_lock_date`
      retorna `2026-10-31` (corte rolling).
- [ ] AC5: Con candidato ya cubierto por el lock, el cierre automático diario retorna
      `applied=false` sin costo de validación; con el servidor reiniciado el día 3, un
      candidato pendiente del día 1 se aplica igual.
- [ ] AC6: Fijar un lock manual menor al vigente (o limpiarlo) responde 400 sin tocar
      la configuración ni auditar `CONFIG_SET`.
- [ ] AC7: El listado de correcciones incluye `timeRecordDate`/`isRecordLocked`
      correctos por fila y la UI no permite Aprobar las bloqueadas.
- [ ] AC8: La suit de integración de records/data-configs y los checks del repo pasan
      sin regresiones (incl. el test de validación >5 s del cierre).

## Restricciones

- Orden de locks uniforme en toda tx que muta jornadas: advisory contable
  `(17018, hashtext('accounting_lock_date'))` → lock de empleado `punch:<id>` → fila.
  Sin N+1: corte efectivo computado una vez por operación; pauta por matriz batch.
- Sin migración: se reutilizan `RECORD_LOCKED`, el campo de configuración existente y
  campos aditivos en respuestas (`timeRecordDate`, `isRecordLocked`); el cambio en
  `GET accounting_lock_date` es semántico (valor efectivo), documentado aquí.
- Rollback: revertir los servicios restaura el comportamiento previo; los rechazos por
  lock no dejan estado parcial (tx abortada).

## Trazabilidad

- Tests: `backend/tests/fastify-integration/records.test.ts` (AC1, AC2, AC3),
  `dataConfigs.test.ts` (AC4, AC5, AC6), listado en `leavesCorrections.test.ts` (AC7),
  Storybook/tests de `RequestsTab` (AC7 UI).
- Docs: `docs/flows/portal-trabajador-y-correcciones.md` y
  `docs/flows/control-horario-y-asistencia.md` (locks y umbrales).
