# ADR-0044: Github Security Hardening

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x

## Contexto

El repo es público en plan Free (verificado por API el 2026-12-13), lo que
otorga gratis: minutos de Actions en runners estándar sin tope, GHCR
público, CodeQL, secret scanning/push protection, rulesets completos y
attestations. Sin embargo: Dependabot alerts y automated fixes estaban
deshabilitados, CodeQL nunca había corrido (404 "no analysis found"), la
detección de inyecciones era `grep` manual en el job `gates` de
`.github/workflows/ci.yml`, y dos rulesets sin regla `pull_request`
permitían pushes directos a `main` sin pasar por los checks de PR. ADR-0014
había desactivado Dependabot por completo porque sus version updates
generaban hasta 25 PRs semanales con CI completo.

## Decisión

1. Se activan vía API las protecciones pasivas gratuitas del plan Free para
   repos públicos: Dependabot alerts, automated security fixes y private
   vulnerability reporting. Secret scanning y push protection ya estaban
   habilitados y se verifican, no se cambian.
2. CodeQL corre como workflow versionado `.github/workflows/codeql.yml`
   (setup avanzado, `build-mode: none`, `security-extended`) para
   `javascript-typescript` y `actions`, en push a `main`, PRs y semanal.
3. `ci.yml` acepta `workflow_call` con `inputs.full`; el workflow
   `nightly.yml` (cron diario + dispatch) lo invoca forzando las tres
   áreas para cubrir la batería pesada que el push a `main` omite por
   diseño (ADR-0013). Los nombres de checks requeridos no cambian.
4. Un único ruleset protege `refs/heads/main` con `deletion`,
   `non_fast_forward`, `pull_request` (0 aprobaciones requeridas: el
   mantenedor único no puede auto-aprobar) y los checks `CI requerido` +
   `Wiki drift gate`. La GitHub App del pin-bot (`6190992`) conserva el
   bypass exclusivo para no romper el pineo de digests de `deploy.yml`.
5. Dependabot version updates se limita a `github-actions`, mensual y con
   grupo único. npm sigue manual por ADR-0014; el gate por PR es
   `dependency-review` con `fail-on-severity: moderate`.
6. Las imágenes GHCR publicadas llevan artifact attestations de
   provenance y SBOM (`anchore/sbom-action` + `attest-build-provenance`),
   verificables sin claves propias. Automatic dependency submission (sin
   endpoint público) se activó por la UI de Settings. Validity checks y
   non-provider patterns no se ofrecen en plan Free: la API los ignora y
   sus filas no aparecen en la UI de Advanced Security.

## Alternativas consideradas

1. Default setup de CodeQL en vez de workflow — descartada: no es revisable
   en git ni comparte el pinning/lint (actionlint) del resto de workflows.
2. Nightly duplicando jobs de `ci.yml` — descartada: derivaría con el
   tiempo; `workflow_call` reutiliza la misma definición.
3. Merge queue — descartada: exige repo público de **organización**; este
   es de cuenta de usuario.
4. Exigir aprobación del CODEOWNERS — descartada: con un único mantenedor
   bloquearía sus propios PRs (el autor no puede aprobarlos).
5. Reactivar Dependabot de npm con grupos — descartada por ADR-0014: el
   ruido de majors supera el beneficio frente a `npm outdated` manual con
   `pre-push` validando.

## Consecuencias

Positivas:

- Alertas de dependencias automáticas sin PRs ni minutos de CI.
- Análisis semántico (CodeQL) sobre los `grep` puntuales de inyección.
- `main` ya no admite pushes directos salvo el pin-bot: todo cambio pasa
  por PR con `CI requerido`.
- Provenance/SBOM verificables de cada digest publicado en GHCR.

Negativas / costos aceptados:

- Primera corrida de CodeQL: posibles alertas históricas que triagen;
  falsos positivos ocasionales en JS/TS.
- El nightly diario consume minutos (ilimitados en público) y puede
  notificar fallos de drift ajenos al trabajo en curso.
- `dependency-review` necesita snapshots del dependency graph en la rama
  base para comparar: se generan con cada push a `main` tras activar
  automatic dependency submission por la UI (2026-12-13).

## Referencias

- `.github/workflows/codeql.yml`, `nightly.yml`, `dependency-review.yml`,
  `labeler.yml` — workflows nuevos.
- `.github/workflows/ci.yml` — `workflow_call.inputs.full`.
- `.github/workflows/deploy.yml` — attestations tras `publish-multiarch`.
- `specs/154-github-security-hardening/spec.md` — evidencia y criterios.
- ADR-0013, ADR-0014, ADR-0043 — decisiones previas de CI.
