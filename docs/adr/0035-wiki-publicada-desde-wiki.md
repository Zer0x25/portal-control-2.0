# ADR-0035: Wiki de operación publicada desde wiki/

- Estado: Aceptado
- Fecha: 2026-12-09
- Autores: zer0x

## Contexto

El repositorio concentra la documentación en `README.md`, `docs/adr/` (más de 30
ADRs), `specs/` (120+ specs) y `docs/flows/` (12 flujos). Es completo para
revisión por PR, pero costoso como puerta de entrada para desarrollo y
operación: no hay un índice navegable con búsqueda propia y la wiki de GitHub
estaba habilitada sin contenido.

GitHub Wiki es un repositorio Git separado (`.wiki.git`) con búsqueda, historial
y edición sin PR. Por defecto solo los colaboradores con write pueden editar una
wiki pública, pero no tiene CI ni revisión. Publicar a mano garantiza deriva.

## Decisión

1. La fuente de verdad de la wiki es `wiki/` en la rama `main`: Markdown plano,
   `Home.md` como portada, `_Sidebar.md` y `_Footer.md`.
2. `.github/workflows/wiki.yml` publica `wiki/` en
   `portal-control-2.0.wiki.git` al hacer push a `main` que toque `wiki/**` o el
   workflow. Usa `contents: write` del `GITHUB_TOKEN`, `strategy: init` (espejo
   exacto, force-push), `preprocess: true` y `disable-empty-commits: true`. Solo
   corre desde `main`.
3. La wiki es una capa de entrada y enlaces, no una copia de ADRs/specs/Swagger.
   Los documentos canónicos siguen en el repo; los enlaces a ellos usan URLs
   absolutas a `main`.
4. `npm run wiki:check` valida Home, Sidebar, páginas huérfanas, títulos H1 y
   ausencia de IPs privadas. `docs-check`, Prettier y `secrets:scan` cubren
   `wiki/` en CI y preflight.
5. Las ediciones directas en la UI de la wiki se sobrescriben en la próxima
   publicación. Los cambios se hacen por PR en `wiki/`; no hay workflow de
   pull-back.
6. La wiki es pública y debe permanecer sanitizada: sin secretos, IPs internas
   ni dominios productivos.

## Alternativas consideradas

1. Wiki editada a mano — descartada: sin revisión ni CI, deriva del código.
2. Espejar todo `docs/` y `specs/` — descartada: duplica contenido, multiplica
   enlaces rotos y hace ilegible la navegación.
3. GitHub Pages — descartada: requiere build y dominio propio; la wiki ya ofrece
   búsqueda e historial para el objetivo de onboarding/runbooks.

## Consecuencias

Positivas:

- Onboarding y runbooks con una URL estable y búsqueda propia.
- Cambios de wiki revisados por PR y validados por CI.
- Fuente versionada en `main`; la wiki se regenera sin pasos manuales.

Negativas / costos aceptados:

- `strategy: init` fuerza un push y descarta el historial propio de la wiki; el
  historial fuente queda en Git.
- Dependencia de una action de terceros
  (`Andrew-Chen-Wang/github-wiki-action`).
- Duplicación controlada: cada página resume y enlaza, no copia.
- La wiki no se actualiza sola cuando cambian los ADRs; los enlaces absolutos a
  `main` siempre ven la última versión.

## Referencias

- `.github/workflows/wiki.yml` — publicación desde `wiki/`.
- `wiki/` — fuente de la wiki.
- `scripts/wiki-check.cjs` — validación de estructura y sanitización.
- `scripts/docs-check.cjs` — enlaces relativos de `wiki/`.
- `package.json` — `wiki:check` y lint-staged.
- `.github/workflows/ci.yml` — gates de wiki.
- `README.md` — enlace de entrada a la wiki.
