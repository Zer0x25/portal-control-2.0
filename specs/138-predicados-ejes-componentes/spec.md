# Spec 138: Predicados Ejes Componentes

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–137

## Problema

La spec 137 migró la derivación de dominio frontend (`calculations.ts`) a los
ejes, pero los predicados en componentes/hook siguen switchando por el string
`status` — y ahí hay drift real, no solo estético: desde la spec 132 la API ya
no puede emitir `status: "SinMarcajeTurnoAsignado"` para registros reales
(`deriveLegacyStatus` lo fusiona en `Ausente`), de modo que la sección de
resolución de anomalía de `QuickActionModal.view` (condicionada a
`status === "AnomaliaManual" || status === "SinMarcajeTurnoAsignado"`) nunca
aparece para filas sin marcaje, aunque el backend sí las lista como anomalías
(`showAnomalies`: fase anómala o día sin ejes sin resolver). Los chequeos de
jornada abierta (`["Laborando","Colacion"].includes(record.status)` en
`TimeRecordRow` y `useQuickActionModalController`, y en
`AnomaliesModal.describeAnomaly`) corren la misma suerte con registros
solo-ejes.

## Alcance

Dentro:

- Helpers en `utils/calculations.ts` junto a `deriveRecordPhase`:
  `isOpenRecord(record)` (fase derivada `Laborando`) e
  `isAnomalyRecord(record)` (fase `AnomaliaManual`, o —con ejes presentes—
  día sin fase/kind, sin resolver y con entrada, espejo del `SinMarcaje`
  fusionado del backend; sin ejes, fallback por `status` histórico).
- Migrar los cuatro sitios: `QuickActionModal.view` (sección resolver
  anomalía), `useQuickActionModalController` (`isShiftOpen`),
  `TimeRecordRow` (barra de progreso) y `AnomaliesModal.describeAnomaly`
  (clasificación "Jornada Excedida"). Sin cambios de props ni de markup.
- Tests: casos de predicados en `calculations.test.ts` (ejes, fallback,
  resuelto no es anomalía, ausencia justificada no es anomalía) y suites
  existentes de los componentes migrados en verde.

Fuera (explícito):

- Filtros UI por estado (`useTimeControl` traduce la selección del filtro a
  `showAnomalies`/`status` para la API): el backend ya traduce `?status=` a
  predicados por ejes (spec 132); cambiar la UI de filtros es otro incremento.
- Badges/etiquetas por `status` (`TIME_RECORD_STATUS_CONFIG`): muestran el
  status computado que la API garantiza; correcto tal cual.
- Cambios en backend.

## Criterios de aceptación

- [x] AC1: Given un registro con ejes (`phase: null`, `absenceKind: null`,
      con `entrada`, sin resolver) y `status: "Ausente"` computado, When se
      evalúa `isAnomalyRecord`, Then es `true` y la sección de resolución de
      `QuickActionModal` se renderiza; Given uno resuelto
      (`resolvedAt` presente) o con ausencia justificada (`absenceKind`),
      Then es `false`. Sin ejes, el fallback por `status` coincide con el
      comportamiento previo.
- [x] AC2: Given `isOpenRecord`, When el registro trae
      `phase: "Laborando"` (con o sin `status`), Then es `true` (barra de
      progreso en `TimeRecordRow`, `isShiftOpen` en el controller y
      clasificación "Jornada Excedida" en `AnomaliesModal`); sin ejes, el
      fallback `status` Laborando/Colacion se conserva.
- [x] AC3: Given las suites de los componentes migrados
      (`AnomaliesModal`, `TimeRecordRow`, `useQuickActionModalController`,
      `TimeControlView`, `DashboardView`) y `calculations.test.ts`, Then
      pasan sin cambios de expectativas salvo los casos nuevos de ejes.
- [x] AC4: Given `frontend` (`check`, lint, jsdom, manifiesto, storybook
      afectado según `stories changed`, `validate:ci:coverage`) y raíz
      (`preflight`), Then todo pasa sin errores nuevos.

## Restricciones

Misma regla de la spec 137: para registros sin ejes el comportamiento es
bit a bit el anterior (fallback). `isAnomalyRecord` con ejes presentes replica
la definición backend de anomalía vigente (`showAnomalies` de `listRecords`)
acotada a registros con entrada. Sin cambios de props/stories: no se altera
el contrato visual de ninguno de los componentes.

## Trazabilidad

- Tests: `calculations.test.ts` (predicados), suites de componentes citadas.
- Docs: esta spec; fila de adopción en ADR-0038 (spec 134 ya la anticipa).
