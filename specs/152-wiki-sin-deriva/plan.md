# Plan 152: Wiki sin deriva (actualización automática)

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. Actualizar la prosa de `wiki/` desde las fuentes canónicas ya
   implementadas (specs 129–151, ADR-0038…0041, dominio en
   `backend/src/domain/`), corrigiendo afirmaciones superadas.
2. Crear `scripts/wiki-drift.cjs`: clasificador de archivos por área,
   evaluador PR (base…head), reporte desde el último commit de `wiki/` y
   generador/checker de secciones con markers. Tests con `node:test`
   (patrón `scripts/release-images.test.cjs`).
3. Envolver la tabla de flujos de `wiki/Flujos-Funcionales.md` en markers
   `wiki-generated:flows-table` y regenerarla desde `docs/flows/_index.md`.
4. Cablear CI: step de frescura de generados y test del tooling en el job
   `Gates`; job nuevo `Wiki drift gate` en PRs con bypass por label.
5. Crear `.github/workflows/wiki-drift.yml` como red de seguridad en `main`:
   deriva ⇒ PR borrador con generados + reporte; sin deriva ⇒ no-op.

## Archivos a tocar

| Archivo                                             | Cambio                                                   |
| :-------------------------------------------------- | :------------------------------------------------------- |
| `wiki/*.md`                                         | Prosa al día (specs 129–151) y markers de generados      |
| `scripts/wiki-drift.cjs`                            | Clasificador, gate PR, reporte y generador               |
| `scripts/wiki-drift.test.cjs`                       | Tests del script                                         |
| `.github/workflows/ci.yml`                          | Steps en `Gates` + job `Wiki drift gate`                 |
| `.github/workflows/wiki-drift.yml`                  | Red de seguridad: PR automático de deriva                |
| `package.json`                                      | Scripts `wiki:drift` y `wiki:generated:*`                |
| `.agents/skills/ci-preflight/scripts/preflight.cjs` | Include generated check junto a `wiki:check`             |
| `.github/pull_request_template.md`                  | Checkbox wiki + bypass documentado                       |
| `docs/adr/0042-wiki-sin-deriva.md`                  | Decisión permanente (enmienda a la consecuencia de 0035) |
| `specs/152-wiki-sin-deriva/*`                       | Esta spec                                                |

## Contratos afectados

Ninguno: sin rutas, esquemas Prisma, `swagger.json` ni SDK. Solo CI,
scripts stdlib y documentación.

## Riesgos y rollback

- Falsos positivos del gate (refactors internos): mitigados con exclusiones
  (tests, generados, snapshots) y bypass por label `wiki-not-required`.
- Fragilidad del parseo de `docs/flows/_index.md`: el checker compara filas
  parseadas de ambos lados; si el índice cambia de formato, falla ruidoso en
  CI en vez de derivar en silencio. Rollback: revertir el PR.

## Verificación

```bash
node --test scripts/wiki-drift.test.cjs
npm run wiki:check
npm run wiki:generated:check
npm run wiki:drift
npm run spec:check
npm run docs:check
npx --yes prettier@3.9.9 --check "wiki/**/*.md" "specs/152-wiki-sin-deriva/*.md" "docs/adr/0042-*.md"
node scripts/wiki-drift.cjs --write-generated   # idempotente
node scripts/wiki-drift.cjs --write-generated   # segunda corrida: sin diff
```
