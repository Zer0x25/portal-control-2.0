# Spec 137: Adopcion Ejes Frontend

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–134

## Problema

La adopción frontend de la serie quedó a medias: la API ya declara y emite los
ejes (spec 134), pero (a) los tipos del frontend redeclarán manualmente los
vocabularios (`TimeRecordStatus` y `DayPhase`/`AbsenceKind`/`ReviewReason` en
`types/time.ts`, `ClockingStatus` y `AttendanceStatus` en `types/ui.ts` /
`time.ts`) contra la decisión de la spec 129 de consumir el enum vía SDK — un
drift silencioso esperando ocurrir; y (b) la derivación en vivo del dominio
frontend (`getEmployeeClockingStatus` y los casos especiales de
`calculateDailyHours` en `utils/calculations.ts`) sigue switchando solo por el
string `status`, de modo que un registro que solo trae ejes (p. ej. la fila
cruda que retorna `POST /api/records`, sin `status` computado) se deriva como
`sin_turno` aunque esté en jornada, y la lógica reimplementa a mano lo que el
backend ya resolvió con `derivePhase` (spec 129).

## Alcance

Dentro:

- Tipos desde el SDK: `TimeRecordStatus`, `AttendanceStatus`, `DayPhase`,
  `AbsenceKind`, `ReviewReason` (en `types/time.ts`) y `ClockingStatus` (en
  `types/ui.ts`) pasan a ser aliases de `components["schemas"][...]` de
  `types/api-schema.ts`. Los consumers no cambian (mismos nombres exportados).
- Derivación axes-first en `utils/calculations.ts`: helper interno
  `deriveRecordPhase(record)` espejo del `derivePhase` backend (fase
  persistida gana; si no, se mapea desde `status` como fallback para
  registros sintéticos/KPI sin ejes). Lo usan `getEmployeeClockingStatus`
  y los dos casos especiales de `calculateDailyHours` (anomalía sin salida;
  jornada abierta).
- `DailyTimeRecordSchema` (zod, `types/schemas.ts`): campos de ejes
  opcionales para que el parseo runtime no los descarte.
- Tests: casos nuevos en `calculations.test.ts` (ejes ganan sobre `status`;
  registro solo-ejes sin `status`; fallback sin ejes conserva el
  comportamiento actual).

Fuera (explícito):

- Migrar predicados en componentes (badges, filtros, modal de acciones):
  siguen consumiendo el `status` computado que la API garantiza; la
  migración por componente es un incremento posterior apoyado en los helpers.
- Listas literales de `z.enum` en schemas zod: son valores runtime y no
  pueden derivarse de tipos; su paridad la da el SDK + `check:sdk`.
- Cambios en backend (el contrato spec 134 ya es la fuente).

## Criterios de aceptación

- [x] AC1: Given `types/time.ts` y `types/ui.ts`, When se inspeccionan, Then
      `TimeRecordStatus`, `AttendanceStatus`, `DayPhase`, `AbsenceKind`,
      `ReviewReason` y `ClockingStatus` son aliases de los componentes del
      SDK generado, sin uniones literales duplicadas.
- [x] AC2: Given un registro con `phase: "Completado"` y `status: "Laborando"`,
      When se deriva el clocking, Then el resultado es `terminada` (ejes
      ganan); Given un registro solo-ejes (`phase: "Laborando"` con entrada,
      sin `status`), Then deriva `en_jornada`; Given un registro solo-`status`
      (sin ejes), Then la derivación coincide con la actual (tests existentes + nuevos en `calculations.test.ts`).
- [x] AC3: Given `calculateDailyHours`, When el registro trae
      `phase: "AnomaliaManual"` sin salida, Then aplica el caso especial de
      anomalía por fase; y la jornada abierta se detecta por fase persistida.
- [x] AC4: Given `frontend` completo (`check`, lint, jsdom, manifiesto,
      `validate:ci:coverage`) y raíz (`lint:budget`, `spec:check`,
      `docs:check`, `preflight`), Then todo pasa sin errores nuevos y sin
      cambios en componentes, stories ni estilos.

## Restricciones

Sin cambios de comportamiento observable para registros que solo traen
`status` (fallback idéntico). El único cambio de salida es para registros
solo-ejes, que antes derivaban `sin_turno` indebidamente. Rollback: revertir
el commit; ningún dato persistido se ve afectado.

## Trazabilidad

- Tests: `frontend/src/utils/calculations.test.ts` (casos axes-first).
- Docs: esta spec; fila de adopción en ADR-0038 si aplica (la nota de la
  spec 134 ya anticipa este incremento).
