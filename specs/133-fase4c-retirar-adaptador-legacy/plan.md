# Plan 133: Fase4c Retirar Adaptador Legacy

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. Inventariar con scan automatizado todos los writes Prisma de `TimeRecord`
   con `status:` inline (43 llamadas, 18 archivos entre `tests/integration`,
   `tests/fastify-integration` y `backend/scripts`) y, sobre esos archivos,
   los usos indirectos: patches de la factory `seedRecord`, `where: { status }`
   y assertions `.status` sobre filas crudas. Clasificar cada sitio:
   create (ejes omitidos = null por default), update (ejes explícitos para
   no alterar la semántica actual del adaptador) o payload API (se conserva:
   `write({ status })` de `fastify-integration/records.test.ts`,
   inputs `saveRecord` y respuestas enriquecidas con `status` computado).
2. Migrar cada sitio a ejes con el mapeo de `dayFieldsForStatus` (ver spec):
   fases a `phase`, kinds a `absenceKind` DbValue, desconocidos/Ausente a
   null. Caso especial de integridad: la adulteración deliberada
   `data: { status: "Alterado" }` pasa a `data: { phase: null, absenceKind: null }`,
   que deriva el mismo status `Ausente` en el payload y sigue rompiendo el hash.
3. Retirar el adaptador de `db.ts` (funciones, call sites en
   `createExtendedClient` y en la extensión de `prismaDirect`, import de
   `dayFieldsForStatus`); `prismaDirect` queda como alias de `directPrisma`.
4. Verificar en orden: scan en cero → `npm run check` backend → unit →
   `test:integration` (DB de test efímera del runner) →
   `test:api:integration` aislada → lint budget, `spec:check`, `docs:check`,
   `preflight`.
5. Cerrar documentación: ADR-0038 (fila Fase 4c) y estado de la spec 132.

## Archivos a tocar

| Archivo                                                             | Cambio                                                                                                                             |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/services/db.ts`                                        | Retirar `stripLegacyTimeRecordStatus`/`translateLegacyTimeRecordWriteArgs`, sus call sites y el import; `prismaDirect` alias plano |
| `backend/tests/fastify-integration/audit.test.ts`                   | create `Presente` → sin status (ejes null)                                                                                         |
| `backend/tests/fastify-integration/dataConfigs.test.ts`             | create `AnomaliaManual` → `phase`                                                                                                  |
| `backend/tests/fastify-integration/importExport.test.ts`            | create `Completado` → `phase`                                                                                                      |
| `backend/tests/fastify-integration/kioskHardening.test.ts`          | create `AnomaliaManual` → `phase`                                                                                                  |
| `backend/tests/fastify-integration/kpis.test.ts`                    | creates `Completado`/`Laborando` → `phase`; `Ausente` → sin status                                                                 |
| `backend/tests/fastify-integration/leavesCorrections.test.ts`       | `seedRecord` base y patches (`En Curso` → ejes null; `Laborando` → `phase`); `updateMany` `En Curso` → ejes null explícitos        |
| `backend/tests/fastify-integration/records.test.ts`                 | create `Completado` → `phase`; update de adulteración `Alterado` → ejes null                                                       |
| `backend/tests/fastify-integration/recordsViewExport.test.ts`       | `createMany` `Completado` → `phase`; `Ausente` → sin status                                                                        |
| `backend/tests/fastify-integration/shiftReports.test.ts`            | create `Ausente` → sin status                                                                                                      |
| `backend/tests/integration/attendance.test.ts`                      | creates `Colacion` → `phase: "Laborando"`; `where: { status }` → `phase`                                                           |
| `backend/tests/integration/auto-close-race.test.ts`                 | create/update → `phase`; assertions sobre filas crudas `.status` → `.phase`                                                        |
| `backend/tests/integration/correction-approve-race.test.ts`         | creates `Completado`/`Laborando` → `phase`                                                                                         |
| `backend/tests/integration/export-streaming.integration.test.ts`    | `createMany` `Completado` → `phase`                                                                                                |
| `backend/tests/integration/integrity.automated.test.ts`             | create `Laborando` → `phase`; assertions de fila cruda → `phase`/ejes null                                                         |
| `backend/tests/integration/kpi.integration.test.ts`                 | creates `Completado` → `phase`                                                                                                     |
| `backend/tests/integration/system.security.test.ts`                 | creates `Laborando` → `phase`                                                                                                      |
| `backend/tests/integration/time-record-anomaly-filter-flow.test.ts` | creates `SinMarcajeTurnoAsignado` → ejes null; `AnomaliaManual` → `phase` (inputs `saveRecord` se conservan)                       |
| `backend/scripts/create_test_record.ts`                             | create `Laborando` → `phase`                                                                                                       |
| `docs/adr/0038-simplificacion-estados-registros.md`                 | Fila de estado Fase 4c cerrada                                                                                                     |
| `specs/132-fase4b-drop-status-column/spec.md`                       | Nota de cierre del adaptador (spec 133)                                                                                            |

## Contratos afectados

Ninguno: sin rutas, sin esquemas Prisma, sin `swagger.json`, sin SDK frontend,
sin migraciones. El cambio es interno a tests/scripts y a la extensión de
clientes Prisma en `db.ts`.

## Riesgos y rollback

- Un write indirecto no detectado por el scan (factory en otro archivo,
  spread dinámico) volvería a aparecer como error de validación Prisma al
  correr las suites reales; la verificación incluye las tres suites con DB
  real para capturarlo.
- El spy de `dbConnectionPool.test.ts` sobre `prismaDirect.$transaction` debe
  seguir funcionando con el cliente plano; se verifica corriendo ese archivo.
- Rollback: revertir el commit restaura el adaptador (ningún dato persistido
  cambia de significado).

## Verificación

```bash
# en backend/
npm run check
npm run test:unit
npm run test:integration
npm run test:api:integration
# en raíz/
npm run lint:budget
npm run spec:check
npm run docs:check
npm run preflight
```
