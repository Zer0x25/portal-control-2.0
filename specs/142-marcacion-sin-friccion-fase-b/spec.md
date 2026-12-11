# Spec 142: Marcación sin fricción (Fase B)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: `docs/adr/0040-marcacion-sin-friccion-fase-b.md`

## Problema

Continúa la spec 141. Tres fricciones restantes del flujo principal:

1. **Colación incompleta <60 min bloquea la salida** (`BREAK_INCOMPLETE_TOO_EARLY`
   en `PunchService` + `canExitWithIncompleteBreak` en `attendanceRules`):
   quien olvidó marcar fin de colación no puede salir antes de 60 min desde
   el inicio de colación, aunque la vía de excepción con revisión ya existe
   para >60 min.
2. **Cualquier licencia bloquea todo el marcaje** (`ON_LEAVE` en
   `PunchService` sin filtrar tipo): un permiso especial —posiblemente
   parcial— impide marcar igual que una licencia médica de día completo.
3. **La UI deshabilita por estado derivado de hoy**: el kiosco solo mira
   registros de hoy y anula la fila en anomalía (`useKioskData`), por lo que
   de noche no ofrece "Fin Jornada" sobre la jornada de ayer y la anomalía
   abierta no se puede cerrar desde la UI; el panel del operador ni siquiera
   habilita "Inicio Jornada" en anomalía (`ClockingPanel`), y el portal del
   trabajador deshabilita "Fin Jornada" en anomalía (`WorkerPortal.view`).

## Alcance

Dentro:

- Salir con colación incompleta permitido siempre (desde el inicio de la
  colación), con `reviewReason=BREAK_INCOMPLETE` y revisión según haya o no
  pauta en snapshot (semántica de excepción existente, sin umbral de 60 min).
- `ON_LEAVE` solo para ausencias de día completo: Licencia Médica,
  Vacaciones y Día Libre. Permiso Especial y Feriado no bloquean el punch.
- Intent explícito en las tres superficies de marcaje (kiosco, panel del
  operador, portal del trabajador): "Fin Jornada" habilitado cuando existe
  una jornada abierta (de hoy, de ayer o en anomalía abierta) y "Inicio
  Jornada" habilitado fuera de jornada abierta de hoy; la validación final
  es del backend con sus mensajes.

Fuera (explícito):

- Segundo corte de colación por día y agregación multi-tramo (Fase C).
- Cambios de contrato HTTP o de esquema Prisma (los códigos de error
  existentes se conservan).

## Criterios de aceptación

- [x] AC1: Salida forzada con colación incompleta de 30 min (y de <1 min en
      dominio) ⇒ permitida; `exceptionApplied=true`,
      `exceptionType=BREAK_INCOMPLETE_TIMEOUT`.
- [x] AC2: Con snapshot de pauta ⇒ `Completado` (sin revisión); sin pauta ⇒
      `AnomaliaManual` con `reviewReason=BREAK_INCOMPLETE`. Salida siempre
      registrada.
- [x] AC3: Licencia Médica, Vacaciones o Día Libre vigente hoy ⇒ punch
      rechazado `ON_LEAVE` (400 vía API con el mensaje existente).
- [x] AC4: Permiso Especial vigente hoy ⇒ el punch procede (entrada creada);
      un registro de Feriado tampoco bloquea.
- [x] AC5: Kiosco: con jornada abierta de ayer o anomalía abierta,
      "Fin Jornada" está habilitado y ejecuta la salida sobre esa fila;
      colación inicio/fin siguen el estado de la fila abierta.
- [x] AC6: Panel del operador: "Inicio Jornada" habilitado en
      anomalía/ausente/por_iniciar; "Fin Jornada"/colación habilitados con
      jornada abierta aunque el estado derivado sea de hoy.
- [x] AC7: Portal del trabajador: "Fin Jornada" habilitado en anomalía con
      fila abierta (la autoridad final es el backend).
- [x] AC8: Regresiones: `canExitWithIncompleteBreak` sigue negando sin
      inicio de colación o con colación finalizada; suites backend
      (unit/integración/API) y frontend afectadas en verde.
- [x] AC9: Gates: backend `validate:ci` + unit + integración + API,
      frontend `check`/`lint`/jsdom afectado, stories afectadas por el
      cambio, `spec:check`, `docs:check`, preflight raíz.

## Restricciones

- Sin migración ni cambio de contrato; rollback = revertir los commits.
- La normalización de tipo de licencia reutiliza `deriveAbsenceKind` del
  dominio (fuente única de variantes con/sin espacios), sin consultas N+1.

## Trazabilidad

- Tests que lo probarán: `backend/tests/unit/domainRules.test.ts`,
  `backend/tests/integration/punch-friction-b.test.ts`,
  `backend/tests/fastify-integration/records.test.ts` (caso HTTP),
  `frontend/src/tests/features/kiosk/useKioskData.regression.test.tsx`,
  `frontend/src/tests/components/time_control/ClockingPanel.spec.tsx`.
- Docs a actualizar: ADR-0040.
