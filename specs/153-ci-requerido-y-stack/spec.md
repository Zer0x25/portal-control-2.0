# Spec 153: CI requerido, filtro stack y guard anti-deriva

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0043-ci-requerido-stack-guard.md`

## Problema

La auditoría de GitHub Actions del 2026-12-13 encontró tres bordes débiles,
todos verificables:

1. La ruleset `main protection` creada el 2026-12-13 exige solo el check
   `Wiki drift gate`. Un PR puede mergearse con `Gates`, `Verify backend` o
   `Verify frontend` en rojo — justo lo que ADR-0014 anticipó al prever
   exigir esos checks "si se activa protección en el futuro". Además, si el
   job `changes` (dorny/paths-filter) falla, los verify se saltan por diseño
   fail-closed y el PR se ve verde solo con gates (riesgo ya anotado en
   ADR-0014).
2. El filtro por cambios de `ci.yml` no tiene salida para el stack: cambios
   en `compose*.yaml`, `nginx/**` o `docker-bake.hcl` no disparan ningún
   job de validación en el PR (el área `stack` de ADR-0014 ya no existe en
   el workflow actual), así que un compose roto se descubre recién en el
   pipeline de release. En el otro extremo, `scripts/**` dispara **ambos**
   verify: el PR #233 (un fix a `scripts/wiki-drift.cjs`, ya testeado en
   `gates`) pagó además Verify backend 4m06s y Verify frontend 4m18s.
3. El workflow `wiki-drift.yml` resetea la rama `chore/wiki-drift-auto`
   desde `main` y hace `push --force` sin mirar si un humano ya pusheó su
   prosa a esa rama (el camino previsto: el PR creado por `GITHUB_TOKEN`
   recién dispara CI cuando un humano pushea un commit).
4. El job `pin-stack-images` del CD pushea directo a `main`, lo que la
   ruleset rechaza al exigir checks para el commit pusheado: en la release
   `v8.53.0` (corrida `49061255790`) el push fue rechazado con GH013
   (`Required status check "Wiki drift gate" is expected`) y `compose.yaml`
   en `main` quedó con los digests de la release anterior pese a que las
   imágenes ya estaban publicadas.

## Alcance

Dentro:

- Job agregador `CI requerido` en `ci.yml`: corre en PRs tras gates,
  wiki-drift, cambios, verify backend/frontend y stack; pasa si todos los
  necesarios están en `success` o `skipped` por área sin cambios, y falla
  si alguno terminó en `failure` o `cancelled`. La ruleset de `main` lo
  exige junto al `Wiki drift gate` ya requerido.
- Salida `stack` en el filtro `changes` (compose, `docker-bake.hcl`,
  `nginx/**`, Dockerfiles backend/frontend, `.env.staging.example` y el
  propio `ci.yml` para ejercitar el job al editarlo) y job liviano
  `Stack config` que valida con `docker compose config -q` (producción y
  staging+images con env dummy), `docker buildx bake -f docker-bake.hcl
--print` y `nginx -t` contra el gateway real con `--add-host`.
- Sub-filtros de scripts: `scripts/**` genérico reemplazado por el único
  script que afecta a ambos paquetes (`scripts/lint-budget.cjs`); el resto
  de `scripts/` ya está cubierto por los tests de `gates`.
- Guard en `wiki-drift.yml`: antes del force-push, si la rama remota tiene
  commits de autor no-bot fuera de `main`, se aborta con warning y el
  workflow termina en verde sin tocar la rama ni el PR.
- Rediseño del pinneo del CD: el job `pin-stack-images` sigue pusheando
  directo a `main` (`[skip ci]`), pero como la GitHub App dedicada
  `zer0x25-portal-control-pin-bot` (único bypass de la ruleset, token
  efímero acotado a `contents: write` solo en ese job y repo). El push
  con `GITHUB_TOKEN` fue rechazado con GH013 en `v8.53.0`, y un PR
  creado por ese token no dispara workflows (anti-recursión), así que
  el check requerido nunca correría sobre un PR de pinneo automático.
- Documentación: ADR-0043, sección CI de la wiki y esta spec.

Fuera (explícito):

- Actualizar majors de actions y Dependabot acotado (quedan como paquete
  siguiente; ver auditoría).
- Test funcional ARM64 en el CD (el pinneo no prueba imágenes: valida
  el gate de staging previo a la publicación).
- Correr la batería pesada en push a `main`: el diseño ADR-0013 se
  mantiene; el job agregador y stack solo corren en PRs.
- Cambios en backend/frontend, contratos API, esquemas o Dockerfiles.

## Criterios de aceptación

- [x] AC1: En todo PR, el job `CI requerido` falla si `Gates`, `Wiki drift
gate`, `changes`, algún `Verify` que corrió o `Stack config` falló o
      fue cancelado; pasa si los que corrieron están en verde y el resto
      quedó `skipped` por área sin cambios (incluido gates en rojo con
      verify saltados).
- [x] AC2: La ruleset `main protection` exige `Wiki drift gate` y
      `CI requerido` (verificado vía API tras el cambio); su única
      bypass list es la GitHub App de pinneo (AC8), sin otros actores.
- [x] AC3: Un PR que toca `compose*.yaml`, `nginx/**`, `docker-bake.hcl` o
      Dockerfiles dispara el job `Stack config` (no los verify pesados) y
      este valida la sintaxis real de ambos composes, el bake y la config
      de nginx; los comandos exactos del job pasan localmente.
- [x] AC4: `scripts/wiki-drift.cjs` ya no dispara los verify (filtro acotado
      a `scripts/lint-budget.cjs`, que sigue disparando ambos); verificado
      leyendo los filtros de `ci.yml`.
- [x] AC5: `wiki-drift.yml` no sobrescribe la rama `chore/wiki-drift-auto`
      cuando tiene commits de autor no-bot fuera de `main` (guard previo
      al force-push, workflow termina en verde con warning); la lógica del
      guard se ejercita contra un repo remoto simulado local.
- [x] AC6: `actionlint` pasa sobre `ci.yml` y `wiki-drift.yml`;
      `spec:check`, `docs:check`, `wiki:check` y `wiki:generated:check`
      en verde; la wiki (`CI-CD-y-Releases`) documenta el check agregador,
      el job de stack y el guard.
- [x] AC7: Sin cambios de comportamiento en backend/frontend ni en
      contratos: en push a `main` el agregador y stack no corren (solo
      gates, como ADR-0013), confirmado por las condiciones `if` de los
      jobs nuevos.
- [x] AC8: `pin-stack-images` pushea el pin a `main` con un token
      efímero de la GitHub App dedicada `zer0x25-portal-control-pin-bot`
      (ID 6190992), único bypass `always` de la ruleset verificado vía
      API; el token se mintea solo en ese job, acotado a
      `contents: write`/`metadata: read` en este repo, y el job no
      referencia los secretos en ningún otro paso. Si no hay diff de
      digests no pushea nada. Verificado con `actionlint`, la lectura
      del job y un minteo local contra la API (201, repo único,
      permisos mínimos); el primer uso real en CI es la release
      siguiente a este cambio.

## Restricciones

- Sin dependencias nuevas: los jobs nuevos usan solo la tooling ya presente
  en el runner (docker/buildx/Compose) y shell mínimo; la lógica de
  resultados del agregador va por env de contexto (`needs.*.result`), sin
  interpolar input de usuario en scripts.
- Los env dummy del job de stack nunca son secretos reales (patrón ya usado
  en `deploy.yml` para staging) y `config -q` no imprime valores.
- Los secretos `PIN_APP_ID`/`PIN_APP_PRIVATE_KEY` solo los referencia el
  step de minteo de `pin-stack-images`; la app está instalada solo en
  este repo y sus únicos permisos son `contents: write` y
  `metadata: read`. La llave privada nunca entra al repo ni a logs.
- Rollback en dos niveles: (a) si el agregador bloquea merges por un bug,
  se quita `CI requerido` de la ruleset (cambio de configuración, sin
  código) y se corrige en un PR nuevo; (b) revertir el PR elimina jobs,
  filtros y guard, conservando la ruleset con solo `Wiki drift gate` y
  retirando el bypass de pinneo junto con la vuelta del job a
  `GITHUB_TOKEN` (el pin volvería a chocar con GH013).

## Trazabilidad

- Tests: `actionlint` en el job `Gates`; comandos del job `Stack config`
  ejercitados localmente antes del PR; guard de `wiki-drift.yml` ejercitado
  contra un remoto simulado; CI del propio PR (toca `ci.yml`, dispara
  backend/frontend/stack y el agregador).
- Docs a actualizar: `docs/adr/0043-ci-requerido-stack-guard.md`,
  `docs/adr/README.md`, `wiki/CI-CD-y-Releases.md`.
