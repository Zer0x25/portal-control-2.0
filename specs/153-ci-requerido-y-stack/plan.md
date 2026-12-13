# Plan 153: CI requerido, filtro stack y guard anti-deriva

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **Job agregador en `ci.yml`** (`ci-required`): `needs: [changes, gates,
wiki-drift, verify-backend, verify-frontend, stack]`, `if: always()` en
   `pull_request`. Un único step toma los `needs.*.result` por env y falla
   ante cualquier `failure`/`cancelled`; `skipped` se acepta (área sin
   cambios). Sin `npm ci` ni checkout: es un job de señal, dura segundos.
2. **Filtro `stack` + sub-filtros de scripts**: `changes.outputs` suma
   `stack`; `backend`/`frontend` dejan de incluir `scripts/**` genérico y
   pasan a `scripts/lint-budget.cjs`. Job `stack` (`Stack config`) con
   `if` por output, `needs: [changes]`: checkout sin credenciales,
   `docker compose config -q` de `compose.yaml` (con `JWT_SECRET` y
   `ALLOWED_ORIGINS` dummy por env) y de `compose.staging.yaml` +
   `compose.images.yaml` (env staging desde el ejemplo + imágenes dummy,
   mismo patrón que `deploy.yml`), `docker buildx bake -f docker-bake.hcl
--print backend frontend gateway` (el `-f` explícito evita que bake
   autodetecte `compose.yaml` y exija el JWT de producción) y `nginx -t`
   montando `nginx.conf`+`conf.d` con `--add-host backend/frontend`
   (los upstream del gateway no resuelven fuera de la red compose).
3. **Guard en `wiki-drift.yml`**: el step "Preparar rama y commit" pasa a
   tener `id: prepare` y resuelve `ready=true/false`. Antes del
   `checkout -B`, hace `git fetch origin "$BRANCH"`; si la rama remota
   tiene commits fuera de `HEAD` cuyo autor no es `github-actions[bot]`,
   emite `::warning::`, deja `ready=false` y sale 0. El step del PR exige
   `ready == 'true'`.
4. **Ruleset**: tras el CI verde del PR y antes del merge, se suma
   `CI requerido` a los required checks de `main protection`
   (`required_status_checks: [{"context":"Wiki drift gate"},{"context":"CI requerido"}]`),
   conservando el resto de reglas tal cual.
5. **Docs**: ADR-0043 (enmienda a las consecuencias de ADR-0013/0014 sobre
   protección y área stack), fila en el índice de ADR, párrafo en la wiki
   de CI/CD.
6. **Pinneo con app dedicada**: el job `pin-stack-images` conserva
   checkout de `main`, descarga del manifiesto publicado, el script
   `pin` (sin tocarlo) y el cierre directo con `[skip ci]`; cambia solo
   la identidad: mintea un token efímero de la GitHub App
   `zer0x25-portal-control-pin-bot` (`actions/create-github-app-token`,
   acotado a `contents: write` en este repo) y hace checkout/push con
   él. La app (instalada solo en este repo, permisos mínimos
   `contents: write` + `metadata: read`) es el único bypass `always`
   de `main protection`, verificado vía API. Descartado el PR del bot:
   un PR creado con `GITHUB_TOKEN` no dispara workflows
   (anti-recursión), así que el `Wiki drift gate` requerido nunca
   correría sobre el PR de pinneo y el merge quedaría bloqueado.

## Archivos a tocar

| Archivo                                     | Cambio                                                                |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `.github/workflows/ci.yml`                  | outputs `stack`, sub-filtros de scripts, jobs `stack` y `ci-required` |
| `.github/workflows/wiki-drift.yml`          | guard previo al force-push (`ready` gating)                           |
| `.github/workflows/deploy.yml`              | `pin-stack-images` pushea con token de la app dedicada de pinneo      |
| `docs/adr/0043-ci-requerido-stack-guard.md` | decisión nueva                                                        |
| `docs/adr/README.md`                        | fila 0043 en el índice                                                |
| `wiki/CI-CD-y-Releases.md`                  | documenta agregador, stack y guard                                    |
| `specs/153-ci-requerido-y-stack/`           | spec, plan y tareas                                                   |

## Contratos afectados

Ninguno: no hay rutas, esquemas Prisma, `swagger.json` ni SDK. Solo cambian
señales de CI (nombres de jobs/checks) y la configuración de la ruleset.

## Riesgos y rollback

- **Agregador bloqueando todo**: si `CI requerido` falla por un bug de
  lógica (p. ej. un `needs` inesperado), se retira de la ruleset en
  minutos sin revertir código; el fix va en un PR aparte.
- **Job de stack rojo por entorno**: los comandos se validaron localmente
  con el mismo docker/compose; si el runner difiere, el job es nuevo y
  nadie depende de él salvo el agregador (mismo rollback: ruleset).
- **Guard demasiado estricto**: un commit humano legítimo en la rama de
  deriva detiene la automatización hasta que el PR se mergee o se limpie;
  es el comportamiento buscado (nunca perder trabajo en silencio).
- Rollback total: revertir el PR; la ruleset vuelve a exigir solo
  `Wiki drift gate` (quitar `CI requerido` antes del revert o el check
  queda `expected` sin job que lo reporte).

## Verificación

- Local: comandos exactos del job stack (`docker compose config -q` ×2,
  `bake --print`, `nginx -t`), simulación del guard contra un remoto
  git local, `actionlint` si está disponible.
- Repo: `npm run spec:check`, `npm run docs:check`, `npm run wiki:check`,
  `npm run wiki:generated:check`, `node --test scripts/wiki-drift.test.cjs`,
  Prettier sobre lo tocado.
- PR: CI completo (backend + frontend corren porque `ci.yml` está en ambos
  filtros; stack corre por el filtro `ci.yml`; el agregador cierra todo).
