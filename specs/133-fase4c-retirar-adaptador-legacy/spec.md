# Spec 133: Fase4c Retirar Adaptador Legacy

- Estado: Implementado (Fase 4c; cierra la serie 129–132)
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–132

## Problema

La spec 132 eliminó `time_records.status` y dejó un adaptador puente en
`backend/src/services/db.ts` (`stripLegacyTimeRecordStatus` /
`translateLegacyTimeRecordWriteArgs`, aplicado en ambos clientes Prisma) que
convierte a ejes cualquier write de `TimeRecord` que aún traiga `status`.
Quedan 43 llamadas inline en 18 archivos de tests/scripts que dependen de él
(más patches de factories y `where`/assertions sobre filas crudas en
`tests/integration`, suite que contra la columna ya dropeada hoy fallaría en
esos puntos). Mientras el adaptador exista, un write nuevo contra el
vocabulario viejo seguirá "funcionando" en silencio: es exactamente la deuda
que la Fase 4c debe cerrar.

## Alcance

Dentro (Fase 4c):

- Migrar todos los writes Prisma de `TimeRecord` en tests y scripts que pasan
  `status:` a los ejes persistidos (`phase`/`absenceKind`), con la misma
  semántica que hoy aplica el adaptador vía `dayFieldsForStatus`:
  - `Laborando`/`Colacion` → `phase: "Laborando"`;
    `Completado` → `phase: "Completado"`;
    `AnomaliaManual` → `phase: "AnomaliaManual"`.
  - Kinds de ausencia → `absenceKind` (DbValue: `LicenciaMedica`,
    `PermisoEspecial`, etc.).
  - `Ausente`, `SinMarcajeTurnoAsignado` y valores desconocidos previos
    (`En Curso`, `Presente`, `Alterado`) → ejes null (omitidos en creates,
    donde son el default; explícitos en updates para preservar la semántica
    actual del adaptador).
- Migrar los `where: { status }` y las assertions sobre filas crudas Prisma
  en `tests/integration` a predicados/assertions por `phase`/`absenceKind`.
- Retirar el adaptador de `db.ts`: funciones `stripLegacyTimeRecordStatus` y
  `translateLegacyTimeRecordWriteArgs`, sus dos call sites (cliente extendido
  y `prismaDirect`), y el import de `dayFieldsForStatus`. `prismaDirect` queda
  como alias plano del cliente directo (misma superficie para
  `withDirectTransaction` y `workCoordinator`).
- Cerrar la trazabilidad documental: fila de estado de la Fase 4c en ADR-0038
  y nota de cierre en la spec 132.

Fuera (explícito):

- Exponer `phase`/`absenceKind` como campos nuevos de la API de registros
  (incremento posterior; hoy viajan solo en filas Prisma y en el snapshot KPI).
- Cambiar el vocabulario del campo API `status` (sigue siendo el histórico
  computado por `deriveLegacyStatus`; frontend intacto).
- El fallback legacy de `DayRecordLike.status` en el dominio: no es deuda de
  BD sino tolerancia del vocabulario API (inputs de `saveRecord`, shapes
  simulados en unit tests y payload de integridad de filas selladas antes del
  drop); `derivePhase`/`deriveAbsenceKind` aceptan un status suelto por diseño.
- Fixtures mock de la suite unit que simulan respuestas API con `status`:
  nunca pasan por la extensión Prisma; no cambian.

## Criterios de aceptación

- [x] AC1: Given el árbol completo, When se escanea en busca de writes Prisma
      de `TimeRecord` con `status:` en `data`/`create`/`update` (tests,
      scripts, src), Then no queda ninguna ocurrencia (scan automatizado = 0).
- [x] AC2: Given las suites `test:unit`, `test:integration`
      (`tests/integration`) y `test:api:integration` (fastify aislada), When se
      ejecutan tras retirar el adaptador, Then pasan sin errores nuevos
      respecto del baseline de la spec 132 (verificado por comparación:
      `attendance` punch-out `PUNCH_COOLDOWN` y KPI "monthly cache"
      workedHours 1≠9 ya fallaban igual en 132; no son de esta spec);
      en particular el test de cadena de integridad que adultera una fila vía
      ejes null sigue detectando `HASH_MISMATCH`, y el flujo de anomalías con
      fila sin ejes (`SinMarcajeTurnoAsignado` histórico) sigue visible en
      `showAnomalies` y sale del filtro tras la corrección.
- [x] AC3: Given `backend/src/services/db.ts`, When se inspecciona, Then no
      existen las funciones del adaptador ni referencias a ellas, y
      `prismaDirect`/`withDirectTransaction` conservan su contrato (el test
      unitario `dbConnectionPool` con spy sobre `$transaction` sigue verde).
- [x] AC4: Given checks de tipos backend, lint budget 0/0, `spec:check`,
      `docs:check` y `preflight` raíz, Then todo pasa sin errores nuevos.
- [x] AC5: Given ADR-0038 y la spec 132, When se revisan, Then registran el
      cierre de la Fase 4c (adaptador retirado en spec 133).

## Restricciones

Sin migración de BD: la columna ya no existe desde la spec 132. La migración
de fixtures debe ser semánticamente idéntica a la del adaptador (mismo
resultado persistido por cada sitio), incluido el caso `updateMany` con
`En Curso` en `leavesCorrections`, donde el adaptador hoy limpia los ejes a
null y así debe quedar. Rollback: revertir el commit de la spec 133 restaura
el adaptador; ningún dato persistido cambia de significado.

## Trazabilidad

- Tests: suites existentes (`tests/unit`, `tests/integration`,
  `tests/fastify-integration`) sin cambios de expectativas salvo la
  representación por ejes en filas crudas.
- Docs: esta spec; cierre de estado en ADR-0038 y spec 132.
