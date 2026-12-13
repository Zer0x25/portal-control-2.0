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

| Área     | Rutas que la activan                                                                 |
| :------- | :----------------------------------------------------------------------------------- |
| Backend  | `backend/**`, `scripts/**`, `.github/workflows/ci.yml`                               |
| Frontend | `frontend/**`, `scripts/**`, `backend/docs/swagger.json`, `.github/workflows/ci.yml` |

Así, un cambio solo de documentación no ejecuta las suites de backend ni frontend.

### Verificación de backend

Corre en PR cuando cambia el backend:

1. `npm ci` y `npx prisma generate`.
2. `validate:ci:coverage`: formato, lint, tipos, guards, SDK, schemas, tests con cobertura y build.
3. `test:api:integration`: levanta un PostgreSQL 18.4 desechable en Docker con `tmpfs`, aplica migraciones y ejecuta la suite HTTP completa.

La suite HTTP verifica el manifiesto de rutas, la validación de mutaciones, la autenticación y la correspondencia con OpenAPI.

### Verificación de frontend

Corre en PR cuando cambia el frontend:

1. `npm ci`.
2. `validate:ci:coverage`: formato, lint budget, tipos, tests, manifiesto del catálogo, tokens, auditoría del design system, build de Storybook, build de producción, runtime de Storybook y bundle budget.
3. Playwright queda instalado para las suites que lo requieran.

## Deploy de un release

`deploy.yml` trabaja con imágenes inmutables y un staging aislado:

| Etapa              | Qué hace                                                                                 |
| :----------------- | :--------------------------------------------------------------------------------------- |
| `build`            | Construye backend, frontend y gateway para `amd64` una sola vez y archiva los candidatos |
| `test-and-publish` | Carga exactamente esos candidatos, levanta un stack aislado y corre el gate funcional    |
| `publish-arm64`    | Construye `arm64` y publica los manifiestos multi-arch en GHCR                           |
| `pin-stack-images` | Fija los digests publicados en `compose.yaml` y commitea con `[skip ci]`                 |

Reglas del pipeline:

- La imagen `amd64` no se reconstruye entre test y publicación: se prueba el artefacto exacto que se publica.
- El gate funcional es bloqueante; la regresión visual es diagnóstica y no bloquea el release.
- El staging usa `compose.staging.yaml` + `compose.images.yaml`, credenciales efímeras y un único puerto local.
- Las imágenes se referencian por `@sha256`, nunca por tag mutable.
- `pin-stack-images` solo escribe si el digest cambió; el commit usa `chore(deploy): pin validated image digests [skip ci]`.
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

## Rollback

1. Identificar el último tag sano y sus digests.
2. Ejecutar el deploy con ese tag o restaurar los digests en `compose.yaml`.
3. Revisar si hubo migraciones nuevas: una imagen anterior puede no ser compatible con un schema ya migrado.
4. Si el rollback requiere revertir datos, usar el respaldo previo y una ventana de mantenimiento.
5. Registrar el incidente y la causa en el PR o issue correspondiente.

## Checklist antes de mergear

- [ ] El PR tiene título Conventional Commit y sin emojis.
- [ ] `npm run preflight -- --pr` pasa en local.
- [ ] Los gates de CI están verdes.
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
- [Workflow CI](https://github.com/Zer0x25/portal-control-2.0/blob/main/.github/workflows/ci.yml)
- [Workflow CD](https://github.com/Zer0x25/portal-control-2.0/blob/main/.github/workflows/deploy.yml)
- [Pruebas y Calidad](Pruebas-y-Calidad.md) y [Despliegue y Operación](Despliegue-y-Operacion.md)
