# Spec 149: Cierre Automatico Correcciones Pendientes

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-12
- ADR relacionado: N/A

## Problema

`ClosureValidationService.applyAccountingAutoClosure` aplica el cierre contable
automático de forma incondicional: avanza `accounting_lock_date` aunque existan
solicitudes de corrección `pending` en el período (solo audita el bloqueo, no lo
resuelve). Después, aprobar esas solicitudes es imposible porque
`CorrectionService.updateStatus` rechaza con `RECORD_LOCKED` cualquier aprobación
sobre un período cerrado (y la transacción revierte el claim, dejando la solicitud
`pending` para siempre). La única salida que hoy queda es el rechazo manual uno a
uno, sin que el trabajador ni el historial distingan un rechazo por cierre.

El seeder reproducía el atrapamiento por otra vía: `Phase2Service.seedCorrectionRequests`
solo excluía jornadas `<= accounting_lock_date` de configuración (que el seeder fija al
fin del mes `n-3`), pero el lock rolling de `isRecordLocked` ya bloquea todo lo anterior
al día 1 del mes anterior. Al recargar un seeder, las solicitudes sembradas para ese
mes intermedio nacían `pending` e inaprobables, y el barrido del cierre automático no
corría porque la siembra no lo disparaba jamás.

## Alcance

Dentro:

- El cierre contable automático expira atómicamente, en la misma transacción que
  avanza `accounting_lock_date`, las solicitudes `pending` cuya jornada cae en el
  período cerrado (hasta el máximo entre el candidato automático y el lock vigente).
- Cada expiración queda resuelta como `rejected` con motivo explícito de cierre
  contable, `resolvedBy` del actor del cierre y auditoría por solicitud compatible
  con `CorrectionService.getHistory`.
- Re-disparar el cierre automático cuando el lock ya cubre el candidato también
  sana las solicitudes zombies preexistentes en el período ya cerrado.
- El resultado del disparo expone cuántas solicitudes expiraron y el mensaje lo
  comunica; se emiten los eventos `correctionRequest:updated` tras el commit.
- El seeder no crea solicitudes atrapadas: su elegibilidad usa el corte efectivo
  `max(lock de configuración, último día bloqueado por el lock rolling)`.
- Al terminar la siembra de correcciones (job y Phase 1), un barrido idempotente
  expira las pendientes que ya estén en período bloqueado efectivo, incluidas las
  zombies de siembras anteriores, sin avanzar el lock de configuración.

Fuera (explícito):

- Aprobar correcciones sobre períodos cerrados: sigue prohibido (`RECORD_LOCKED`).
  Un período cerrado es inmutable; la corrección no se aplica retroactivamente.
- Bloquear el cierre automático cuando hay pendientes: el cierre automático es
  incondicional por diseño (corre el día 1 sobre el mes `n-2`, con auditoría
  proactiva previa en `auditClosureHealth`).
- Cambios al cierre manual (`ConfigService`): ya bloquea si hay pendientes en la
  ventana incremental; las zombies anteriores a la ventana se sanan con el
  barrido del cierre automático.
- Anomalías `AnomaliaManual` del período: se congelan con el cierre como hasta
  ahora; no son solicitudes procesables por esta vía.

## Criterios de aceptación

- [ ] AC1: Dado un `TimeRecord` dentro del período del candidato automático y una
      `CorrectionRequest` suya en `pending`, al disparar el cierre automático la
      solicitud queda `rejected` con `resolvedBy` = actor, `resolvedAt` fijado,
      `rejectionReason` que menciona el cierre contable, y el `TimeRecord` sin cambios.
- [ ] AC2: Las solicitudes `pending` fuera del período cerrado (fecha posterior al
      candidato) permanecen `pending` y aprobables.
- [ ] AC3: Existe una auditoría `CORRECTION_REQUEST_STATUS_UPDATED` por solicitud
      expirada (visible en el historial) y el resumen del cierre registra el conteo.
- [ ] AC4: Re-disparar el cierre cuando `applied=false` expira igualmente las
      pendientes zombies del período ya cerrado y reporta el conteo.
- [ ] AC5: La expiración es atómica con el avance del lock: si la transacción
      falla, no quedan solicitudes expiradas ni lock avanzado ni eventos emitidos.
- [ ] AC6: Aprobar una corrección de un período cerrado sigue rechazándose con
      `RECORD_LOCKED` sin mutar la jornada (comportamiento existente, sin regresión).
- [ ] AC7: Dado un `TimeRecord` en el mes bloqueado solo por el lock rolling
      (posterior al lock de configuración del seeder), la siembra de correcciones
      no le crea solicitudes; solo crea para jornadas posteriores al corte efectivo.
- [ ] AC8: Dado el re-disparo/siembra sobre una DB con pendientes zombies en
      período bloqueado efectivo, el barrido de fin de siembra las expira a
      `rejected` con motivo de cierre y no toca las posteriores al corte.

## Restricciones

- Constitución III (transacciones directas con `DIRECT_URL` y advisory lock
  `accounting_lock_date` para `set_config`/lock): la expiración corre dentro de la
  misma `withDirectTransaction` del cierre, bajo el mismo advisory lock que
  serializa a los escritores de jornada y de correcciones.
- Sin N+1: un solo `findMany` batch de pendientes en el corte, un `updateMany`
  condicional por `status='pending'` (idempotente frente a carreras) y un
  `createMany` de auditorías.
- Sin migración: `status` es texto libre y `rejected` ya es un estado conocido por
  API, historial y frontend; no se crea un estado nuevo.
- Rollback: revertir el cambio de `closureValidationService` restaura el cierre
  anterior; las solicitudes ya expiradas quedan `rejected` con su motivo (estado
  final correcto) y no requieren migración inversa.

## Trazabilidad

- Tests que lo probarán: integración Fastify en
  `backend/tests/fastify-integration/dataConfigs.test.ts` (cierre automático con
  pendiente dentro/fuera del corte y re-disparo sanador); anti-regresión existente
  `correctionServiceSeal.anti-regression.test.ts` cubre AC6.
- Docs a actualizar: `docs/flows/portal-trabajador-y-correcciones.md` (efecto del
  cierre contable sobre solicitudes pendientes).
