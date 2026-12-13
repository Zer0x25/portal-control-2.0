# ADR-0042: Wiki sin deriva (gate en PR y PR automático en main)

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x

## Contexto

ADR-0035 publicó la wiki desde `wiki/` con revisión por PR, pero aceptó como
consecuencia negativa que “la wiki no se actualiza sola cuando cambian los
ADRs”. La evidencia posterior lo confirmó: entre el último cambio de
contenido de `wiki/` (`d2320414`, 2026-12-11) y `75bfad70` (2026-12-12)
entraron 36 commits con las specs 141–151 y los ADR-0038…0041 sin tocar
`wiki/`; el workflow de publicación (`.github/workflows/wiki.yml:7-12`) solo
corre si el push toca `wiki/**` y el checkbox del PR template
(`.github/pull_request_template.md:11`) es manual y no verificable. La wiki
quedó describiendo el modelo anterior a los ejes del día y a la marcación sin
fricción.

## Decisión

La wiki se mantiene al día con tres mecanismos complementarios, sin cambiar
el modelo de publicación de ADR-0035:

1. **Gate anti-deriva en el PR.** `scripts/wiki-drift.cjs --base <ref>
--head <ref>` clasifica los archivos del PR por área (fuentes backend/
   frontend, specs, ADR, flujos, contrato OpenAPI, Prisma, compose,
   workflows). Si hay cambios relevantes sin tocar `wiki/`, el job
   `Wiki drift gate` de `ci.yml` falla y lista las páginas a revisar.
   Exclusiones: tests, stories, cliente Prisma generado y snapshots. Bypass
   explícito y auditable: label `wiki-not-required` en el PR.
2. **Secciones generadas determinísticamente.** El contenido inventariable
   (hoy: la tabla de flujos en `wiki/Flujos-Funcionales.md`, regenerada
   desde el índice canónico `docs/flows/_index.md`) vive entre markers
   `wiki-generated:<nombre>`; CI exige frescura con comparación semántica
   de filas (`--check-generated`) y el script la regenera
   (`--write-generated`).
3. **Red de seguridad automática en `main`.** El workflow `wiki-drift.yml`
   (push con rutas relevantes, semanal y manual) compara `main` contra el
   último commit que tocó `wiki/`; ante deriva abre o actualiza un PR
   borrador `chore/wiki-drift-auto` con las secciones generadas al día y un
   reporte de deriva (specs/ADR/commits nuevos y páginas a revisar). El PR
   se revisa y mergea como cualquier otro: no hay auto-merge ni generación
   de prosa por máquina.

Esta decisión enmienda la consecuencia negativa de ADR-0035 sobre la deriva;
el resto de ADR-0035 (fuente en `wiki/`, publicación por espejo, sanitización)
sigue vigente.

## Alternativas consideradas

1. Solo recordar en el template (statu quo) — descartada: es el mecanismo
   que ya derivó entre el 2026-12-09 y el 2026-12-12.
2. Gate estricto sin bypass — descartada: refactors internos y fixes menores
   pagarían fricción de wiki; el label deja la excepción explícita y visible
   en el PR.
3. Generar toda la wiki (o la prosa) desde specs/código con IA en CI —
   descartada: prosa no verificable, costo y resultados no determinísticos;
   la automatización cubre detección, inventario y borrador, no la redacción.
4. Espejar `docs/` y `specs/` en la wiki — descartada ya en ADR-0035:
   duplica contenido y multiplica mantenimiento.

## Consecuencias

Positivas:

- La deriva se detecta en el PR que introduce el cambio, con la lista de
  páginas afectadas; ya no depende de la memoria del autor.
- Los pushes directos a `main` y los bypasses quedan cubiertos por el PR
  automático semanal, con el inventario regenerado siempre al día.
- Costo marginal en CI: un script stdlib sin dependencias y un job corto
  que solo corre en PRs.

Negativas / costos aceptados:

- Falsos positivos ocasionales del clasificador: se pagan actualizando la
  wiki o con el label `wiki-not-required` (decisión visible en el PR).
- La prosa sigue exigiendo redacción humana/agente: el sistema garantiza
  que la deriva se vea y se proponga el arreglo, no que se escriba sola.
- Dos mecanismos que mantener (gate + red de seguridad) en vez de uno; el
  script es la única fuente de clasificación para ambos.

## Referencias

- `scripts/wiki-drift.cjs` — clasificador, gate, reporte y generador.
- `scripts/wiki-drift.test.cjs` — tests del mecanismo.
- `.github/workflows/ci.yml` — job `Wiki drift gate` y frescura de generados.
- `.github/workflows/wiki-drift.yml` — PR automático de deriva en `main`.
- `specs/152-wiki-sin-deriva/spec.md` — criterios de aceptación.
- ADR-0035 — publicación de la wiki desde `wiki/` (enmendado en su
  consecuencia de deriva).
