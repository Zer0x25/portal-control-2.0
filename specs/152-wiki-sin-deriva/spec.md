# Spec 152: Wiki sin deriva (actualización automática)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0042-wiki-sin-deriva.md`

## Problema

La wiki publicada desde `wiki/` (ADR-0035) deriva del código porque ningún
mecanismo la actualiza cuando cambian las fuentes canónicas: el workflow de
publicación solo corre si el push toca `wiki/**`
(`.github/workflows/wiki.yml:7-12`) y el PR template solo pide actualizarla
como checkbox manual (`.github/pull_request_template.md:11`). Evidencia: la
wiki nació el 2026-12-09; el último cambio de contenido fue `d2320414`
(2026-12-11, una línea de MFA) y entre ese commit y `75bfad70` (2026-12-12,
release 8.52.0) entraron 36 commits —specs 141–151, ADR-0038…0041, runbook de
despliegue— sin tocar `wiki/`. Resultado: `wiki/Operacion-de-Tiempo.md`
seguía describiendo el `status` único y el auto-cierre fijo de 14 h cuando el
dominio ya persiste ejes `phase`/`absenceKind`/`reviewReason`
(`backend/src/domain/dayState.ts:31-46`) y umbrales por pauta
(`backend/src/domain/attendanceRules.ts:121,128-130`). ADR-0035 aceptó esta
deriva como consecuencia negativa; toca cerrar ese hueco.

## Alcance

Dentro:

- Actualizar el contenido de `wiki/` al estado actual: ejes del día y
  multi-tramo (specs 129–134, ADR-0038/0041), marcación sin fricción
  (specs 141–142, ADR-0039/0040), filtros por ejes y `employeeRut` (spec 145),
  bandeja de revisión (spec 146), KPIs operativos (spec 147), explicación al
  trabajador (spec 148), cierre contable y locks de periodo (specs 149–150),
  UI/UX de configuración (spec 151) y runbook de despliegue/rollback.
- Gate anti-deriva en PRs: `scripts/wiki-drift.cjs` clasifica los archivos
  del PR; si hay cambios relevantes (fuentes, specs, ADR, flujos, contrato,
  Prisma, compose, workflows) sin tocar `wiki/`, el job `Wiki drift gate` de
  CI falla con la lista de páginas a revisar. Bypass explícito: label
  `wiki-not-required` en el PR.
- Secciones generadas determinísticamente: la tabla de flujos de
  `wiki/Flujos-Funcionales.md` se regenera desde `docs/flows/_index.md`
  (`--write-generated`) y su frescura se valida en CI
  (`--check-generated`, comparación semántica de filas).
- Red de seguridad en `main`: workflow `wiki-drift.yml` (push con rutas
  relevantes, semanal y manual) que ante deriva abre o actualiza un PR
  borrador `chore/wiki-drift-auto` con las secciones generadas al día y un
  reporte (commits, specs y ADR desde el último commit de `wiki/`, páginas a
  revisar). Nunca mergea solo.

Fuera (explícito):

- Generación automática de prosa semántica: la redacción sigue siendo
  humana/agente revisada por PR; la automatización cubre detección, gate,
  regeneración determinística y apertura del PR de deriva.
- Auto-merge del PR de deriva o publicación sin revisión.
- Cambios de comportamiento en backend/frontend, contratos o esquemas.
- Actualizar `docs/flows/*` (fuente canónica de flujos): se enlaza, no se
  reescribe en esta spec.

## Criterios de aceptación

- [x] AC1: La wiki describe los ejes del día (`phase`, `absenceKind`,
      `reviewReason`, resolución; `status` como derivado legacy), la
      agregación multi-tramo por día y los umbrales por pauta
      `max(12, pauta+2)` / `max(14, pauta+4)`; ya no afirma el auto-cierre
      fijo de 14 h ni el `ON_LEAVE` universal.
- [x] AC2: La wiki describe la marcación sin fricción: la anomalía no bloquea
      (nuevo tramo), salir con colación incompleta nunca bloquea por tiempo,
      `ON_LEAVE` solo para ausencias de día completo, e intent explícito en
      UI por fila abierta.
- [x] AC3: Están documentados: filtros por ejes y `employeeRut` (145),
      bandeja de revisión del supervisor (146), `POST /api/kpis/operational`
      y auditoría `PUNCH_REJECTED` (147), explicación al trabajador (148),
      cierre contable con expiración de pendientes y locks endurecidos
      (149–150), UI/UX de configuración y centro de correos (151), y el
      runbook de despliegue/rollback con restore drill.
- [x] AC4: `node scripts/wiki-drift.cjs --base <ref> --head <ref>` sale con
      código 1 si el rango toca archivos relevantes sin tocar `wiki/`, y 0
      si toca `wiki/`, si solo toca tests/generados, o con bypass
      (`WIKI_DRIFT_BYPASS=1`); `--json` expone áreas y páginas afectadas.
- [x] AC5: `node scripts/wiki-drift.cjs --check-generated` valida que la
      tabla de flujos de la wiki coincide semánticamente con
      `docs/flows/_index.md`, y `--write-generated` la regenera de forma
      idempotente (correrlo dos veces no produce diff la segunda).
- [x] AC6: CI [gate] corre en PRs (`Wiki drift gate` en `ci.yml`, con bypass
      por label `wiki-not-required`), valida el tooling con
      `node --test scripts/wiki-drift.test.cjs` y exige las secciones
      generadas frescas en el job `Gates`.
- [x] AC7: El workflow `wiki-drift.yml` corre en push a `main` con rutas
      relevantes, semanal y manual; ante deriva crea/actualiza el PR
      borrador de deriva con el reporte y las secciones generadas, y no abre
      nada si no hay deriva.
- [x] AC8: Gates del repo en verde para lo tocado: `wiki:check`,
      `wiki:generated:check`, `docs:check`, `spec:check`, tests del script,
      Prettier y `actionlint` sobre los workflows nuevos/modificados.

## Restricciones

- Cero dependencias nuevas: scripts con Node stdlib solamente, como
  `scripts/wiki-check.cjs`; Git vía `execFileSync` con argv (sin shell ni
  interpolación, Sentinel Journal).
- La comparación de secciones generadas es semántica (filas normalizadas),
  inmune al padding de tablas de Prettier.
- Compatibilidad: `wiki:check` conserva su contrato; la publicación de la
  wiki (ADR-0035) no cambia.
- Rollback: revertir el PR elimina gate, workflow y secciones generadas; la
  wiki vuelve al modelo manual anterior sin pérdida (los markers son
  comentarios HTML inertes).

## Trazabilidad

- Tests: `scripts/wiki-drift.test.cjs` (clasificación, evaluación PR,
  round-trip de la tabla de flujos, idempotencia y detección de deriva).
- Docs a actualizar: `wiki/` (esta spec), `docs/adr/0042-wiki-sin-deriva.md`,
  `.github/pull_request_template.md`.
