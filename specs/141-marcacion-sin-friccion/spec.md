# Spec 141: Marcación sin fricción (Fase A)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: `docs/adr/0039-marcacion-sin-friccion.md`

## Problema

El flujo principal de marcación (kiosco y panel) queda bloqueado por reglas de
orden que actúan como compuertas en vez de marcas para revisión:

- Un trabajador que queda en anomalía no puede seguir marcando el mismo día:
  la fila `AnomaliaManual` se selecciona como jornada actual y la secuencia
  continúa sobre ella, o el guard anti-duplicado
  (`backend/src/services/PunchService.ts` guard `existingRecord`) responde
  `ALREADY_PUNCHED_IN`/`WORKDAY_FINISHED` ante cualquier entrada nueva.
- No es posible marcar dos veces el mismo día (segundo tramo tras cerrar la
  jornada), aunque la BD lo permite (sin `@@unique(employeeId, date)` en
  `backend/prisma/schema.prisma`, solo índice).
- Turno nocturno (ej. 20:00→08:00): la selección de fila por
  `updatedAt desc` puede preferir la fila de hoy sobre la jornada abierta de
  ayer, y los umbrales planos de 12h (anomalía) / 14h (auto-cierre) ignoran la
  pauta guardada en el snapshot (`scheduledHours`), marcando como anómalo todo
  turno nocturno legítimo >12h.

## Alcance

Dentro:

- La anomalía deja de bloquear: se registra para revisión, el trabajador
  siempre puede seguir marcando (entrada nueva tras cierre/anomalía).
- Segunda entrada el mismo día tras jornada cerrada (segundo tramo).
- Turno nocturno: la jornada abierta de ayer tiene prioridad ante salida; los
  umbrales de exceso/auto-cierre se calculan contra la pauta
  (`max(12, scheduled+2)` y `max(14, scheduled+4)`).

Fuera (explícito):

- Fase B: desbloqueo de licencia parcial (`ON_LEAVE`), salida con colación
  incompleta <60 min, botones de intent explícito en UI.
- Fase C: agregación multi-tramo en KPI/asistencia diaria/export (las vistas
  de día que asumen 1 fila siguen sin sumar el segundo tramo; el punch y el
  listado de registros quedan correctos).
- Cambios de contrato HTTP, esquema Prisma o migraciones.

## Criterios de aceptación

- [x] AC1: Fila de hoy en anomalía con salida ya registrada + nueva entrada
      (forzada o automática) ⇒ se crea un segundo registro `Laborando` hoy;
      la fila anómala queda intacta para revisión.
- [x] AC2: Jornada `Completado` hoy + nueva entrada forzada ⇒ se crea un
      segundo registro el mismo día (ya no `WORKDAY_FINISHED`).
- [x] AC3: Auto-cierre por umbral el mismo día + entrada inmediata ⇒ la fila
      vieja queda `AnomaliaManual` (AUTO_CLOSE) y la entrada nueva se crea,
      sin `ALREADY_PUNCHED_IN`.
- [x] AC4: Jornada abierta de ayer (`Laborando`, colación completa) + fila
      `Ausente`/`null` de hoy + salida (forzada o automática) ⇒ la salida cae
      en la fila de ayer; la de hoy no recibe entrada.
- [x] AC5: Umbral de exceso contra pauta: duración ≤ `max(12, scheduled+2)`
      cierra `Completado`; sobre el umbral ⇒ `AnomaliaManual` **con salida
      registrada** (nunca bloqueada).
- [x] AC6: Auto-cierre contra pauta `max(14, scheduled+4)`; una salida
      forzada sobre fila abierta excedida se registra igual (con anomalía si
      aplica AC5), nunca se descarta por auto-cierre.
- [x] AC7: Anomalía abierta sin salida: entrada nueva crea registro nuevo sin
      tocar la anómala; salida forzada la cierra sobre su propia fila.
- [x] AC8: Regresiones preservadas: entrada forzada con jornada `Laborando`
      abierta hoy ⇒ `ALREADY_PUNCHED_IN`; secuencia automática intacta sobre
      jornada abierta; cooldown 15s y lock advisory por empleado sin cambios.
- [x] AC9: Gates: unit de umbrales + integración de punch acotada verdes,
      `backend check/lint`, `check:sdk` sin cambios, `docs:check` y preflight.

## Restricciones

- Constitución: sin migración ni cambio de contrato (rollback = revert del
  commit backend). Lock advisory y cooldown se mantienen (anti-duplicado es
  corrección, no fricción).
- Batch-fetch: prohibidas consultas iterativas por fila; la selección nueva
  resuelve en ≤2 consultas acotadas dentro de la misma transacción.

## Trazabilidad

- Tests que lo probarán: `backend/tests/unit/attendanceRules.test.ts`
  (umbrales), `backend/tests/integration/punch-friction.test.ts` (AC1–AC8),
  `attendance.test.ts` y `punch-race.test.ts` como regresión.
- Docs a actualizar: ADR-0039 (decisión permanente: anomalía no bloquea).
