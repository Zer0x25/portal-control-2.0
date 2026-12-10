# Spec 135: Deuda Tests Integracion

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: N/A (deuda de tests detectada en spec 133)

## Problema

Dos tests de `backend/tests/integration` fallan de forma determinista y
quedaron documentados como preexistentes en la spec 133 (verificados idénticos
en el baseline 132). La investigación de esta spec determina que **no son
bugs de producto**: son expectativas de test obsoletas frente a dos cambios
posteriores a su redacción.

1. `kpi.integration.test.ts` "should use monthly cache when a month is
   locked" espera `workedHours 9.0` tras alterar la fila origen vía
   `updateMany` directo. Obtiene `1.0` (= dato alterado 18−16−1 colación).
   Causa: `e204846` (2026-10-07, "fix(kpis): invalidate monthly cache on
   source changes") introdujo el guard de revisión en el snapshot mensual —
   el trigger `kpi_source_changed` sobre `time_records` sube la revisión al
   editar, `readMonthlyBreakdown` invalida el envelope y `ensureMonthlyCache`
   regenera desde el dato vivo. El test (2026-10-02) es anterior al guard.
2. `attendance.test.ts` "should complete a full punch-out flow after punching
   in" encadena entrada→salida en milisegundos y recibe `PUNCH_COOLDOWN`
   (guard de 15 s en `PunchService`). El test nunca respetó el cooldown; la
   suite fastify (`kioskHardening`) ya resuelve el mismo escenario retrocediendo
   la `entrada` 20 s.

## Alcance

Dentro:

- `kpi.integration.test.ts`: reescribir el escenario con la semántica vigente:
  con el mes bloqueado y sin cambios de origen el detalle usa el snapshot
  (9.0); tras alterar la fuente, la revisión invalida y el detalle regenera
  (1.0). Sin cambios de producto.
- `attendance.test.ts`: retroceder la `entrada` del registro del punch-in
  previo en 20 s antes del punch-out (precedente `kioskHardening`), sin tocar
  el cooldown del servicio.

Fuera (explícito):

- Cambiar la semántica del guard de revisión ni del cooldown (decisiones de
  producto vigentes, `e204846` y `PunchService`).
- Incorporar `tests/integration` como gate de CI (decisión de gobernanza
  separada; su runner hoy mezcla suites vía merge de configs).

## Criterios de aceptación

- [x] AC1: Given el escenario de caché mensual, When el mes está bloqueado
      sin cambios de origen, Then `getDetailedReport` devuelve el snapshot
      (`workedHours 9.0`); When luego se altera la fila origen, Then la
      revisión invalida el snapshot y el detalle regenera (`1.0`).
- [x] AC2: Given el flujo entrada→salida de attendance, When la `entrada`
      se retrocede 20 s entre ambos punches, Then el punch-out completa
      (`SALIDA`, registro `Completado`) sin `PUNCH_COOLDOWN`.
- [x] AC3: Given la corrida focalizada de `tests/integration` en DB fresca,
      Then los 13 archivos pasan sin fallas (49/49), y las puertas de
      tipos/lint/spec/docs/preflight siguen en verde.

## Restricciones

Solo se modifican tests: ningún cambio en `src/` ni en migraciones. Si la
investigación hubiera encontrado bug de producto, se habría abierto spec
separada; la evidencia (`e204846` posterior al test, precedente de
`kioskHardening`) confirma deuda de test.

## Trazabilidad

- Tests: `kpi.integration.test.ts`, `attendance.test.ts` (únicos archivos
  tocados, más esta spec).
- Gate: corrida focalizada `vitest.integration.config.ts` sobre
  `tests/integration` (la suite no corre en CI; ver spec 133).
