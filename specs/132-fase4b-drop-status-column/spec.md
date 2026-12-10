# Spec 132: Fase4b Drop Status Column

- Estado: Implementado (Fase 4b; adaptador legacy retirado en spec 133, Fase 4c)
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–131

## Problema

Tras las specs 129–131, `time_records.status` es una columna legacy en dual-write:
los ejes `phase`/`absence_kind` (spec 130) ya contienen la verdad, pero la columna
sigue existiendo y varios lectores/escritores aún la usan directamente (filtros
`notIn` en punch, query de anomalías de cierre, payload canónico de integridad,
vista materializada `monthly_employee_kpis`). Mantenerla invita a seguir escribiendo
contra el vocabulario viejo y a que un escritor nuevo olvide el dual-write.

## Alcance

Dentro (Fase 4b):

- `deriveLegacyStatus(record)` en `dayState`: reconstruye el string histórico
  desde `phase`/`absenceKind`/marcajes (`Colacion` si inicio sin fin, kind
  canónico, `AnomaliaManual`, `Completado`, `Laborando`, `Ausente` por defecto).
  Es la base del `status` computado en responses y del hash de integridad.
- Backend deja de leer/escribir la columna en todos los sitios de `src`
  (punch, auto-cierre, licencias, correcciones, resolve-anomaly, saveRecord,
  seeder, exports, cierre contable, KPI, `dailyAttendance`): los writers persisten
  solo ejes; los lectores usan `derivePhase`/`deriveAbsenceKind`/`deriveLegacyStatus`;
  el filtro `?status=` y `showAnomalies` de `listRecords` se traducen a predicados
  por columnas. La API conserva el campo `status` computado (contrato intacto).
- Hash de integridad: el payload usa `record.status ?? deriveLegacyStatus(record)`,
  preservando la cadena para filas selladas con el string histórico.
- Adaptador de transición en `db.ts`: si un write Prisma de `TimeRecord` trae
  `status` (fixtures de tests, scripts), se convierte a ejes con
  `dayFieldsForStatus` y se elimina el arg antes de ejecutar. Puente temporal;
  se retira en 4c cuando los fixtures migren.
- Migración: barrido final de backfill desde `status` (filas que lo eludan),
  recreación de la vista `monthly_employee_kpis` con `status` derivado por CASE
  (misma forma y columnas; `refresh_monthly_kpis` intacta), `DROP COLUMN status`.
- Schema Prisma sin la columna; `time_records.status` deja de existir.

Fuera (explícito):

- Retirar el adaptador de `db.ts` y migrar los fixtures de tests que aún pasan
  `status` en creates Prisma (Fase 4c).
- Exponer `phase`/`absenceKind` como campos nuevos de la API de registros.
- Cambiar el vocabulario del campo API `status` (sigue siendo el histórico
  computado; frontend no se toca).

## Criterios de aceptación

- [x] AC1: Given una BD con la migración aplicada, When se inspecciona el schema,
      Then `time_records.status` no existe y `monthly_employee_kpis` sigue
      consultable/refrescable con las mismas columnas.
- [x] AC2: Given los flujos de punch, auto-cierre, licencias, correcciones y
      resolve-anomaly, When se ejecutan en integración, Then las filas persisten
      ejes correctos sin escribir `status` y el hash de integridad verifica sin
      roturas (incluidas filas selladas antes del drop en la misma suite).
- [x] AC3: Given un registro de cada eje, When se deriva el status legacy,
      Then coincide con el string que el dual-write histórico habría persistido
      (tests unitarios de `deriveLegacyStatus`, incl. `Colacion` y kinds).
- [x] AC4: Given `GET /api/records?status=X` para cada valor histórico X, When se
      lista, Then el filtro devuelve las filas equivalentes por ejes (integración).
- [x] AC5: Given un create Prisma de test con `status` legacy vía `prismaDirect`,
      When se ejecuta, Then el adaptador persiste ejes y no falla por la columna
      inexistente.
- [x] AC6: Given checks de tipos, lint budget, unit e integración backend y
      `preflight`, Then todo pasa sin errores nuevos.

## Restricciones

La vista se recrea en la misma migración antes del DROP (dependencia directa de
la columna). El orden es: backfill final → drop/recreate vista → drop columna.
`refresh_monthly_kpis()` no depende de la columna (resuelve el nombre en runtime)
y no se toca. El payload de integridad no cambia de composición para filas con
`status` histórico: se deriva el mismo string.

Riesgo aceptado y registrado: filas persistidas históricas con
`status='SinMarcajeTurnoAsignado'` (si existieran en algún entorno) se derivan
como `Ausente` tras el drop; si su hash se selló con el string viejo, la
verificación las reportará como rotas (son anomalías de todos modos). En la DB
dev local no existe ninguna.

## Trazabilidad

- Tests: `dayState.test.ts` (deriveLegacyStatus), suites de integración existentes
  (records, kioskHardening, kpis, integrity) contra DB migrada.
- Docs: esta spec; fila de estado en ADR-0038 cerrada en spec 133 (Fase 4c).
