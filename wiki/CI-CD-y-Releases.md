# CI/CD y Releases

## Modelo de ramas y entrega

```mermaid
flowchart LR
  PR[Pull request] --> CI[CI por cambios]
  CI --> M[Merge a main]
  M --> RP[release-please]
  RP -->|release PR| M
  RP -->|tag vX.Y.Z| CD[Deploy]
  CD --> GHCR[Imágenes multi-arch en GHCR]
  CD --> PIN[compose.yaml con digests]
  M --> W[Publicación de wiki]
```

- Todo cambio entra por pull request con Conventional Commits.
- `release-please` observa `main` y mantiene un PR de release; al mergearlo crea el tag `vX.Y.Z`.
- El deploy se dispara por tag `v*`, por `workflow_dispatch` o como workflow reutilizable desde `release-please`.
- La wiki se publica aparte, solo desde `wiki/` en `main`.

## CI en pull requests

`ci.yml` se ejecuta en cada PR y en push a `main`. En PR corre la batería completa; en push a `main` solo corren los gates rápidos de gobernanza, porque el PR ya validó lo pesado (ADR-0013/ADR-0014). Un push directo a `main` queda cubierto por el hook local `pre-push`.

### Gates

El job `Gates (agentic, spec, docs)` corre siempre y valida:

- Escaneo de secretos (`npm run secrets:scan`).
- Convenciones del repositorio y guardrails.
- Alineación de la versión de Node.js con `.nvmrc` (26.13.0).
- `actionlint` sobre los workflows.
- Herramientas de imágenes de release (`release-images.test.cjs`).
- Título del PR en formato Conventional Commits.
- Criterios de aceptación en specs.
- Enlaces de Markdown, índice de ADRs y estructura de la wiki.
- Prettier sobre `docs/adr`, `specs`, `.agents`, `wiki` y `AGENTS.md`.

### Detección de cambios

`dorny/paths-filter` decide qué jobs pesados corren:

| Área     | Rutas que la activan                                                                                              |
| :------- | :---------------------------------------------------------------------------------------------------------------- |
| Backend  | `backend/**`, `scripts/lint-budget.cjs`, `.github/workflows/ci.yml`                                               |
| Frontend | `frontend/**`, `scripts/lint-budget.cjs`, `backend/docs/swagger.json`, `.github/workflows/ci.yml`                 |
| Stack    | `compose*.yaml`, `docker-bake.hcl`, `nginx/**`, Dockerfiles de backend/frontend, `.env.staging.example`, `ci.yml` |

Solo `scripts/lint-budget.cjs` (leído por ambos paquetes) dispara los verify; el resto de `scripts/` ya está cubierto por los tests del job `Gates` (spec 153).

Así, un cambio solo de documentación no ejecuta las suites de backend ni frontend.

### Verificación de backend

Corre en PR cuando cambia el backend:

1. `npm ci` y `npx prisma generate`.
2. `validate:ci:coverage`: formato, lint, tipos, guards, SDK, schemas, tests con cobertura y build.
3. `test:api:integration`: levanta un PostgreSQL 18.4 desechable en Docker con `tmpfs`, aplica migraciones y ejecuta la suite HTTP completa.

La suite HTTP verifica el manifiesto de rutas, la validación de mutaciones, la autenticación y la correspondencia con OpenAPI.

### Validación del stack

Corre en PR cuando cambia el área `stack` (job `Stack config`), sin construir imágenes de aplicación:

1. `docker compose config -q` de `compose.yaml` (producción, con env dummy de CI) y de la combinación staging + `compose.images.yaml` + `compose.fastify-staging.yaml`, más `compose.db.dev.yaml`.
2. `docker buildx bake -f docker-bake.hcl --print backend frontend gateway`.
3. `nginx -t` del gateway con los upstream `backend`/`frontend` resolubles vía `--add-host`.

El e2e completo contra el stack sigue siendo exclusivo del pipeline de release.

### Verificación de frontend

Corre en PR cuando cambia el frontend:

1. `npm ci`.
2. `validate:ci:coverage`: formato, lint budget, tipos, tests, manifiesto del catálogo, tokens, auditoría del design system, build de Storybook, build de producción, runtime de Storybook y bundle budget.
3. Playwright queda instalado para las suites que lo requieran.

### Check requerido (`CI requerido`)

La ruleset `main protection` exige el job `Wiki drift gate` y el check agregador `CI requerido` (spec 153 / [ADR-0043](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0043-ci-requerido-stack-guard.md)); su única bypass list es la GitHub App dedicada al pinneo de digests (abajo). El agregador corre al final del PR y resume los resultados de `changes`, `Gates`, `Wiki drift gate`, ambos verify y `Stack config`: pasa si todo lo que corrió está en verde (`skipped` por área sin cambios no bloquea) y falla si cualquier necesario terminó en rojo o cancelado — incluido el caso en que la detección de cambios falle y los verify se salten. Así ningún PR mergea con la batería pesada en rojo aunque el workflow sume jobs nuevos mañana, siempre que se agreguen a su lista `needs`.

## Deploy de un release

`deploy.yml` trabaja con imágenes inmutables y un staging aislado:

| Etapa              | Qué hace                                                                                                   |
| :----------------- | :--------------------------------------------------------------------------------------------------------- |
| `build`            | Construye backend, frontend y gateway para `amd64` una sola vez y archiva los candidatos                   |
| `test-and-publish` | Carga exactamente esos candidatos, levanta un stack aislado y corre el gate funcional                      |
| `publish-arm64`    | Construye `arm64` y publica los manifiestos multi-arch en GHCR                                             |
| `pin-stack-images` | Fija los digests publicados en `compose.yaml` y pushea a `main` como la GitHub App de pinneo (`[skip ci]`) |

Reglas del pipeline:

- La imagen `amd64` no se reconstruye entre test y publicación: se prueba el artefacto exacto que se publica.
- El gate funcional es bloqueante; la regresión visual es diagnóstica y no bloquea el release.
- El staging usa `compose.staging.yaml` + `compose.images.yaml`, credenciales efímeras y un único puerto local.
- Las imágenes se referencian por `@sha256`, nunca por tag mutable.
- `pin-stack-images` solo pushea si algún digest cambió: mintea un token efímero de la GitHub App dedicada `zer0x25-portal-control-pin-bot` (spec 153 / ADR-0043), único bypass de la ruleset, con alcance `contents: write` solo en ese job y repo, y commitea `chore(deploy): pin validated image digests [skip ci]`. El push con `GITHUB_TOKEN` lo rechaza la ruleset (GH013, release `v8.53.0`) y un PR creado por ese token no dispara workflows, así que el check requerido nunca correría sobre un PR de pinneo automático. Los secretos `PIN_APP_ID`/`PIN_APP_PRIVATE_KEY` solo los referencia ese job.
- El deploy no corre en cada push a `main`: solo con tag o disparo manual.

### Disparo manual

Desde Actions → **Portal Control CD** → **Run workflow** se puede indicar un `tag_name`. El workflow resuelve el código fuente, construye y valida antes de publicar.

### Performance manual

`performance.yml` se ejecuta solo a mano y exige las tres referencias inmutables (`backend`, `frontend`, `gateway` con digest). Levanta el stack con esas imágenes y ejecuta la auditoría de rendimiento; no publica nada.

## Versionado y release-please

- `release-please-config.json` y `.release-please-manifest.json` definen el versionado.
- Los commits se parsean como Conventional Commits: `tipo(scope opcional): mensaje`, sin emojis.
- Los tipos habituales son `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`.
- Un `feat` produce minor; un `fix` o `perf`, patch; un cambio incompatible requiere `!` o `BREAKING CHANGE`.
- El PR de release actualiza versiones y changelog; al mergearlo se crea el tag y se dispara el deploy.
- Los commits de documentación no generan deploy.

## Publicación de la wiki

`.github/workflows/wiki.yml` corre en `main` cuando cambia `wiki/**` o el propio workflow:

- Publica el contenido de `wiki/` en el repositorio `.wiki.git`.
- Usa `strategy: init`, `preprocess: true` y `disable-empty-commits: true`.
- El espejo es exacto: una edición directa en la wiki se pierde en la próxima sincronización.
- El commit de la wiki referencia el SHA de `main`.
- La fuente de verdad y su historial viven en `wiki/` ([ADR-0035](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0035-wiki-publicada-desde-wiki.md)).

### Anti-deriva automática de la wiki

La publicación anterior no basta: si un cambio no toca `wiki/`, la wiki publicada envejece en silencio. Desde la spec 152 / [ADR-0042](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0042-wiki-sin-deriva.md) hay tres mecanismos:

| Mecanismo                  | Dónde                                      | Qué hace                                                                                                                                                                  |
| :------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gate anti-deriva en PRs    | Job `Wiki drift gate` en `ci.yml`          | Falla si el PR toca fuentes, specs, ADR, flujos, contrato, Prisma, compose o workflows sin tocar `wiki/`; lista las páginas a revisar. Bypass: label `wiki-not-required`. |
| Secciones generadas        | `scripts/wiki-drift.cjs --write-generated` | Regenera el inventario desde la fuente canónica (hoy: tabla de flujos desde `docs/flows/_index.md`); CI exige frescura con `--check-generated`.                           |
| Red de seguridad en `main` | `.github/workflows/wiki-drift.yml`         | Ante deriva (push relevante, semanal o manual), abre/actualiza un PR borrador con los generados al día y el reporte de deriva. Nunca mergea solo.                         |

`scripts/wiki-drift.cjs` es la única fuente de clasificación para los tres mecanismos (sin dependencias; tests en `scripts/wiki-drift.test.cjs`). Comandos locales: `npm run wiki:drift`, `npm run wiki:generated:check`, `npm run wiki:generated:update`.

El ancla del reporte de deriva es el último merge (cadena first-parent de `main`) que tocó `wiki/`, o cuyo mensaje lleva el trailer `Wiki-not-required:` — ese trailer se deja en el merge commit de un PR bypaseado (`gh pr merge --body "Wiki-not-required: <motivo>"`) para que la red de seguridad no vuelva a reportar ese cambio como deriva. Usar first-parent evita contar como deriva los commits de una misma rama cuyo merge sí actualizó la wiki.

La red de seguridad nunca sobrescribe trabajo humano: si la rama `chore/wiki-drift-auto` ya tiene commits de autor no-bot fuera de `main` (la prosa pusheada para que CI corriera en el PR), el workflow aborta con warning y deja rama y PR intactos (spec 153).

## Seguridad de GitHub y workflows

Desde la spec 154 / [ADR-0044](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0044-github-security-hardening.md), el repo (público, plan Free) activa las protecciones gratuitas de ese plan:

| Pieza                               | Dónde                                                   | Qué hace                                                                                                    |
| :---------------------------------- | :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------- |
| CodeQL                              | `.github/workflows/codeql.yml`                          | Análisis semántico JS/TS + actions en push, PR y semanal.                                                   |
| Nightly completo                    | `.github/workflows/nightly.yml`                         | Diario (07:00 UTC): reutiliza `ci.yml` con `full: true` para cubrir lo que el push a `main` omite.          |
| Dependency review                   | `.github/workflows/dependency-review.yml`               | Bloquea PRs con dependencias vulnerables `moderate` o mayor.                                                |
| Labeler por paths                   | `.github/workflows/labeler.yml` + `.github/labeler.yml` | Etiquetas `backend`, `frontend`, `stack`, `ci`, `docs`, `dependencies` sin ejecutar código del head del PR. |
| Alertas de Dependabot + auto-fixes  | Settings del repo (API)                                 | Alertas pasivas y PRs de corrección; sin version updates de npm (ADR-0014).                                 |
| Dependabot de acciones              | `.github/dependabot.yml`                                | Solo `github-actions`, mensual y en un PR agrupado.                                                         |
| Secret scanning + push protection   | Settings del repo                                       | Bloquean pushes con credenciales; complementan `npm run secrets:scan`.                                      |
| Ruleset de `main`                   | Settings → Rules                                        | Exige PR (0 aprobaciones) + `CI requerido` + `Wiki drift gate`; bypass exclusivo de la app del pin-bot.     |
| Reporte privado de vulnerabilidades | `SECURITY.md`                                           | Canal privado vía Security → Advisories.                                                                    |

**Triage de alertas:** CodeQL escanea con `.github/codeql/codeql-config.yml`, que excluye tests, e2e, scripts CLI locales y herramientas de carga (la señal queda en `backend/src`, `frontend/src` y los workflows). Todas las actions externas de los workflows están pineadas al SHA completo del commit (con la versión en comentario, p. ej. `@<sha> # v4`); Dependabot de acciones actualiza esos pines. Las alertas de `src/` que son falsos positivos por diseño (p. ej. el branch de salud detallada tras autenticación server-side) se descartan desde la pestaña Security **con motivo escrito**; nunca se descartan alertas de Dependabot sin actualizar la dependencia (p. ej. `unzipper` vía `overrides` en `backend/package.json` por el Zip Slip parchado en 0.12.5, alcanzable vía exceljs al importar planillas). Una alerta de secret scanning se trata como incidente: revocar/rotar el secreto antes de limpiar el historial. Para Dependabot (npm): la jerarquía es actualizar la directa → transitiva dentro de rango → `override` acotado y testeado → actualizar el padre; solo se descarta como _won't fix_ cuando no hay fix limpio **y** la instancia es inalcanzable (p. ej. `uuid` vía exceljs: la CVE exige un `buf` que exceljs nunca pasa; `css-what`/`csv-parse` vía artillery y `glob`/`minimatch` vía `@lhci/cli`: tooling dev/de carga sin exposición en producción). `effect` (vía `@prisma/config`, pin exacto) se cierra con el próximo bump menor de `prisma`; corre solo en CLI local. Las actualizaciones de versión de npm siguen manuales por ADR-0014, con un batch mensual; las de GitHub Actions sí van por Dependabot agrupado.

**Automatic dependency submission** está activado en Settings → Security and quality → Advanced Security (toggle de UI sin endpoint en la API de Free): genera snapshots del dependency graph en cada push a `main` para que `dependency-review` compare. Validity checks y non-provider patterns no se ofrecen en plan Free.

Los workflows llamados por `uses:` heredan el techo de permisos del job llamador: si un job anidado pide `id-token: write` o `attestations: write` (como `publish-arm64` en `deploy.yml` para firmar provenance/SBOM), el llamador debe concederlos en sus `permissions`; si no, GitHub aborta el workflow completo con `startup_failure` en vez de degradar permisos.

GitHub bloquea `pull_request_target` por defecto en repos públicos (policy vigente desde 2026-12-02): hace falta una Actions policy que lo permita. Hay exactamente una, acotada a `.github/workflows/labeler.yml`, creada vía API (`POST /repos/:owner/:repo/actions/policies`): ningún otro workflow puede usar ese evento.

## Rollback

1. Identificar el último tag sano y sus digests.
2. Ejecutar el deploy con ese tag o restaurar los digests en `compose.yaml`.
3. Revisar si hubo migraciones nuevas: una imagen anterior puede no ser compatible con un schema ya migrado.
4. Si el rollback requiere revertir datos, usar el respaldo previo y una ventana de mantenimiento.
5. Registrar el incidente y la causa en el PR o issue correspondiente.

## Checklist antes de mergear

- [ ] El PR tiene título Conventional Commit y sin emojis.
- [ ] `npm run preflight -- --pr` pasa en local.
- [ ] Los gates de CI están verdes y el check `CI requerido` pasó.
- [ ] Si cambió un contrato, Swagger y SDK están actualizados.
- [ ] Si cambió un flujo, `docs/flows/` está actualizado.
- [ ] Si cambió la operación o el onboarding, `wiki/` está actualizado (el gate anti-deriva lo exige en cambios relevantes; si no aplica, label `wiki-not-required`).
- [ ] Si el cambio es arquitectónico, existe ADR.

## Referencias

- [ADR-0013: CI en main sin repetir la batería pesada](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0013-ci-pr-full-deploy-main-gates.md)
- [ADR-0014: CI por cambios](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0014-ci-por-cambios-ahorro-minutos.md)
- [ADR-0016: E2E contra staging local](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0016-e2e-staging-local.md)
- [ADR-0035: wiki publicada desde wiki/](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0035-wiki-publicada-desde-wiki.md)
- [ADR-0042: wiki sin deriva](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0042-wiki-sin-deriva.md)
- [ADR-0043: CI requerido, filtro stack y guard anti-deriva](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0043-ci-requerido-stack-guard.md)
- [ADR-0044: GitHub security hardening](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0044-github-security-hardening.md)
- [Workflow CI](https://github.com/Zer0x25/portal-control-2.0/blob/main/.github/workflows/ci.yml)
- [Workflow CD](https://github.com/Zer0x25/portal-control-2.0/blob/main/.github/workflows/deploy.yml)
- [Pruebas y Calidad](Pruebas-y-Calidad.md) y [Despliegue y Operación](Despliegue-y-Operacion.md)
