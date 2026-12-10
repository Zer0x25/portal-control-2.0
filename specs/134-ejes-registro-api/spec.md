# Spec 134: Ejes Registro API

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–133

## Problema

Desde la spec 132 la verdad del estado del día son los ejes persistidos
(`phase`, `absenceKind`, `reviewReason`, `resolvedBy`, `resolvedAt`,
`resolution`), pero el contrato HTTP no los declara: `AttendanceRecordResponse`
solo expone el `status` histórico computado. En runtime los ejes ya viajan en
el payload (los retornos de lista/punch/save/resolve propagan la fila Prisma),
pero sin declarar en OpenAPI ningún consumidor tipado puede usarlos sin
depender de campos fantasma, y el SDK frontend no los expone. Es el incremento
diferido explícito de las specs 132–133.

## Alcance

Dentro:

- Declarar los seis ejes en `AttendanceRecordResponseSchema`
  (`backend/src/models/schemas/time-correction.schemas.ts`) como opcionales y
  nullable, con enums OpenAPI nuevos `DayPhase` (Laborando/Completado/
  AnomaliaManual), `AbsenceKind` (valores DbValue persistidos: Vacaciones,
  LicenciaMedica, PermisoEspecial, Feriado, DiaLibre) y `ReviewReason`
  (EXCEEDED_14H/12H, BREAK_INCOMPLETE, MISSING_EXIT/ENTRY). `resolution`
  (columna `String` libre) y `resolvedBy`/`resolvedAt` como string nullable.
- Regenerar `backend/docs/swagger.json` y el SDK frontend
  (`frontend/src/types/api-schema.ts`) con el runbook `api-contracts-sync`,
  y actualizar los snapshots de contrato backend afectados.
- Frontend: exponer los campos opcionales tipados en `DailyTimeRecord`
  (`frontend/src/types/time.ts`) con los mismos enums; el SDK regenerado es
  la fuente del contrato.
- Verificar en integración que lista, save, punch y resolve-anomaly emiten
  los ejes persistidos correctos (incl. null en días sin fase/kind).

Fuera (explícito):

- Migrar la UI o los predicados frontend de `status` a ejes (incremento
  posterior de adopción; aquí solo contrato + tipos).
- Cambiar el vocabulario de `absenceKind` a labels con espacios
  (`Licencia Médica`): se declara el valor DbValue tal como persiste, igual
  que ya viaja en runtime; el label canónico sigue disponible vía `status`.
- Declarar ejes en otros recursos (KPI diario, exportaciones): este alcance
  es la respuesta de registros (`AttendanceRecordResponse`).

## Criterios de aceptación

- [x] AC1: Given `AttendanceRecordResponse`, When se regenera el contrato,
      Then declara `phase`, `absenceKind`, `reviewReason`, `resolvedBy`,
      `resolvedAt` y `resolution` (opcionales/nullable) con los componentes
      `DayPhase`, `AbsenceKind` y `ReviewReason`, y `check:sdk` pasa sin drift.
- [x] AC2: Given los endpoints de registros (lista, save, punch,
      resolve-anomaly), When se ejercitan en la suite aislada, Then la
      respuesta incluye los ejes persistidos correctos (p. ej. registro
      completado con `phase: "Completado"`, ausencia con `absenceKind`) y
      null donde no aplica.
- [x] AC3: Given el SDK frontend regenerado, When se revisa
      `frontend/src/types/api-schema.ts`, Then `AttendanceRecordResponse`
      incluye los seis campos; `DailyTimeRecord` los expone tipados como
      opcionales, y `npm run check` + jsdom en frontend pasan.
- [x] AC4: Given las puertas completas (backend `check`, unit,
      `test:schemas-refactor`, `test:api:integration`; frontend
      `validate:ci:coverage`; raíz lint budget, `spec:check`, `docs:check`,
      `preflight`), Then todo pasa sin errores nuevos.

## Restricciones

Cambio aditivo de contrato: ningún campo existente cambia de tipo o nombre y
ninguna ruta nueva se agrega (el `routeManifest` no se altera). Los campos
nuevos son opcionales porque no todos los caminos de retorno enriquecen igual
(save/resolve retornan la fila cruda, lista/punch retornan enriquecido).
Rollback: revertir el commit deja el payload runtime idéntico (los campos ya
viajaban sin declarar).

## Trazabilidad

- Tests: `tests/fastify-integration/records.test.ts` (ejes en respuestas),
  snapshots `api-contract`/`swagger.snapshot` regenerados, suite jsdom
  frontend sin cambios de expectativas salvo tipos.
- Docs: esta spec; nota de contrato en ADR-0038.
