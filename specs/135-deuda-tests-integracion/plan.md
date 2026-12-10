# Plan 135: Deuda Tests Integracion

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. KPI (`tests/integration/kpi.integration.test.ts`): insertar la lectura de
   detalle **antes** de alterar la fila origen y asertar `9.0` (snapshot);
   mantener la alteración y la lectura posterior asertando la regeneración
   (`1.0`) con comentario que cita el guard de revisión (`e204846`) y el
   trigger `kpi_source_changed`. Renombrar el título del test para reflejar
   ambas fases.
2. Attendance (`tests/integration/attendance.test.ts`): al inicio del test
   de punch-out, retroceder 20 s la `entrada` del registro más reciente del
   empleado (el creado por el test de punch-in anterior), con comentario que
   cita el cooldown de 15 s y el precedente en `kioskHardening`.
3. Verificar focalizado sobre DB fresca (`pweb3_test` recreada + migrate
   deploy): `tests/integration` completa; luego `check`, lint budget,
   `spec:check`, `docs:check`, `preflight`.

## Archivos a tocar

| Archivo                                             | Cambio                                                        |
| --------------------------------------------------- | ------------------------------------------------------------- |
| `backend/tests/integration/kpi.integration.test.ts` | Escenario en dos fases (snapshot → invalidación por revisión) |
| `backend/tests/integration/attendance.test.ts`      | Backdate de `entrada` 20 s antes del punch-out                |
| `specs/135-deuda-tests-integracion/*`               | Spec, plan y tareas                                           |

## Contratos afectados

Ninguno: solo tests de integración. Sin cambios en `src/`, migraciones ni
contratos HTTP/OpenAPI.

## Riesgos y rollback

- El valor regenerado (1.0) depende de la deducción de colación programada
  del patrón del empleado de test; es el valor que el código produce hoy en
  baseline, verificado en ambas corridas previas (spec 133).
- Rollback: revertir el commit restaura los tests previos (rojos).

## Verificación

```bash
# backend/ (DB de test fresca en pweb3_test)
npx vitest run --config vitest.integration.config.ts tests/integration
npm run check
# raíz/
npm run lint:budget && npm run spec:check && npm run docs:check && npm run preflight
```
