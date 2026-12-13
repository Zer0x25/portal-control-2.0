# ADR-0043: CI requerido con job agregador, filtro stack y guard anti-deriva

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x
- Spec related: `specs/153-ci-requerido-y-stack/spec.md`

## Contexto

ADR-0013 repartió la validación (PR completo, `main` solo gates) en un
contexto sin branch protection: el repo, en plan gratuito privado, no podía
exigir checks. ADR-0014 agregó el filtro por cambios y dejó anotado que
"si se activa protección en el futuro, exigir `Gates`, `Verify backend`,
`Verify frontend` y `E2E Smoke`". El 2026-12-13 se creó la ruleset
`main protection` exigiendo solo `Wiki drift gate` (spec 152), así que un
PR puede mergearse hoy con la batería pesada en rojo.

La auditoría de workflows del mismo día midió además dos costos del filtro
actual: (1) cambios en `compose*.yaml`/`nginx/**`/`docker-bake.hcl` no
disparan ningún job — el área `stack` prevista en ADR-0014 no está en el
`ci.yml` actual — y un compose roto se detecta recién en la release;
(2) `scripts/**` dispara ambos verify, y el PR #233 (fix a
`scripts/wiki-drift.cjs`, ya cubierto por el test del job `gates`) pagó
4m06s de backend y 4m18s de frontend extra. Por último, el workflow
`wiki-drift.yml` (#231 fue su primer uso real) resetea y fuerza-sube la
rama `chore/wiki-drift-auto` sin verificar trabajo humano previo.

## Decisión

1. **Un check requerido agregador.** El job `CI requerido` de `ci.yml`
   corre en todo PR tras los jobs de validación y resume sus resultados:
   verde solo si ningún necesario falló o fue cancelado; los `skipped` por
   área sin cambios no bloquean. La ruleset de `main` exige ese check (más
   el `Wiki drift gate` existente) en vez de enumerar cada job — así un
   `changes` roto ya no puede dejar un PR "verde" solo con gates, y el
   contrato ante la ruleset es un único nombre estable aunque mañana se
   agreguen o partan jobs.
2. **Validación liviana del stack en el PR.** El filtro de cambios suma la
   salida `stack`; cuando dispara, el job `Stack config` valida sin
   construir imágenes de aplicación: `docker compose config -q` de
   producción y de staging+images (con env dummy, mismo patrón que el CD),
   `bake --print` de `docker-bake.hcl` y `nginx -t` del gateway. El e2e
   completo contra el stack sigue siendo exclusivo de la release
   (ADR-0029); esto cubre la clase de error "sintaxis/referencias rotas",
   que es la que un cambio de compose/nginx introduce en un PR.
3. **Sub-filtros de scripts por consumidor.** Solo `scripts/lint-budget.cjs`
   (que leen ambos paquetes) dispara los verify; el resto de `scripts/`
   queda cubierto por los tests que `gates` ya corre (`wiki-drift.test.cjs`,
   `release-images.test.cjs`, escaneos de gobernanza).
4. **La red anti-deriva nunca sobrescribe trabajo humano.** Antes de
   resetear `chore/wiki-drift-auto`, `wiki-drift.yml` verifica que la rama
   remota no tenga commits de autor no-bot fuera de `main`; si los tiene,
   aborta con warning y deja rama y PR intactos.

5. **El pinneo pushea como una GitHub App dedicada.** Con la ruleset
   activa, el push directo del job `pin-stack-images` a `main` con
   `GITHUB_TOKEN` es rechazado (GH013: falta el check requerido para ese
   commit), como ocurrió en la release `v8.53.0` (corrida `49061255790`),
   que dejó `compose.yaml` con los digests anteriores tras publicar las
   imágenes. El job conserva el cierre directo con `[skip ci]`, pero
   mintea primero un token efímero de la app dedicada
   `zer0x25-portal-control-pin-bot` (instalada solo en este repo,
   permisos mínimos `contents: write` + `metadata: read`; token acotado
   a ese permiso solo en este job) y hace checkout/push con esa
   identidad. La app es el único actor de la bypass list de la ruleset
   (verificado vía API). Sin diff de digests no pushea nada. La
   recuperación de `v8.53.0` entró por PR manual (#234) porque el pin
   ya existía como rama local antes de crear la app.

Esta decisión enmienda la consecuencia de ADR-0014 que dejaba la
protección como trabajo futuro y restituye, acotada a validación de
configuración, el área `stack` de esa misma ADR; el cierre directo a
`main` del pinneo definido en ADR-0029/ADR-0014 se conserva, cambiando
solo la identidad que pushea (app dedicada en vez de `GITHUB_TOKEN`).
El resto de ADR-0013 (reparto PR/main) y ADR-0014 (ahorro por cambios)
sigue vigente.

## Alternativas consideradas

1. Exigir cada check por separado en la ruleset (`Gates`, `Verify backend`,
   `Verify frontend`, `Stack config`) — descartada: los verify se saltan
   por área sin cambios, y el significado de un check requerido saltado
   (¿pasa? ¿bloquea?) es ambiguo; el agregador lo resuelve explícitamente
   y deja un único contrato.
2. Correr la batería pesada también en push a `main` — descartada: reabre
   el costo que ADR-0013 eliminó midiendo (~12 runner-min por merge); la
   garantía "el PR validó lo pesado" se sostiene exigiendo su resultado.
3. Correr el e2e de staging en PRs que tocan compose — descartada por
   costo y por ADR-0029: el e2e pertenece a la release; el job de stack
   cubre sintaxis e interpolación, que es donde un PR de compose se rompe.
4. Ramas de deriva únicas por detección (`chore/wiki-drift-<fecha>`) en vez
   de guard — descartada: proliferan PRs borrador abiertos y se pierde el
   "un solo PR de deriva" de la spec 152; el guard conserva un PR único y
   nunca pisa trabajo humano.
5. Bypass de la ruleset para la integración de GitHub Actions, para que el
   pinneo siga pusheando directo a `main` — descartada: todo workflow con
   `contents: write` podría saltarse los checks requeridos en `main`. La
   misma lógica descarta el PR de pinneo creado por el propio bot: un PR
   abierto con `GITHUB_TOKEN` no dispara workflows (anti-recursión de
   GitHub), así que el check requerido `Wiki drift gate` nunca correría
   sobre ese PR y su merge quedaría bloqueado sin un push humano. El
   bypass acotado a una app creada solo para pinnear (token efímero,
   un repo, `contents: write`) conserva el cierre automático sin abrir
   la excepción a ningún otro workflow.

## Consecuencias

Positivas:

- Ningún PR mergea con la batería pesada en rojo: el merge queda bloqueado
  por el check agregador, no por disciplina del autor.
- Un compose/nginx/bake roto falla en el PR en ~30 s, no en la release.
- PRs que solo tocan scripts de tooling dejan de pagar ~8 runner-min de
  verify innecesarios.
- La red anti-deriva no puede destruir prosa humana ya pusheada.

Negativas / costos aceptados:

- El agregador es un job más que hay que mantener alineado con los jobs de
  validación (si se agrega un verify nuevo y no se suma a sus `needs`, el
  check requerido no lo cubrirá; queda documentado en `ci.yml`).
- Todo cambio a `ci.yml` paga además el job de stack (~30 s) para
  ejercitarlo; es deliberado y barato.
- El job de stack no construye imágenes backend/frontend ni corre e2e: un
  Dockerfile con un `COPY` a ruta inexistente solo se detecta en la
  release (misma frontera aceptada que antes, pero ahora el resto del
  stack sí se valida temprano).
- La ruleset gana una bypass list con un único actor (la app de pinneo):
  si la llave privada de la app se filtra, un atacante podría pushear a
  `main` saltando los checks. Se mitiga con token efímero por job
  (revocado al terminar), instalación solo en este repo, permisos
  mínimos y rotación regenerando la llave desde la misma app.

## Referencias

- `.github/workflows/ci.yml` — jobs `Stack config` y `CI requerido`, filtro `stack`.
- `.github/workflows/wiki-drift.yml` — guard previo al force-push.
- `.github/workflows/deploy.yml` — job `pin-stack-images` con token de la app dedicada.
- Ruleset `main protection` — required checks `Wiki drift gate` + `CI requerido`; bypass único: app `zer0x25-portal-control-pin-bot` (ID 6190992).
- `specs/153-ci-requerido-y-stack/spec.md` — criterios de aceptación.
- ADR-0013 / ADR-0014 — reparto PR/main y filtro por cambios (enmendados en lo citado).
