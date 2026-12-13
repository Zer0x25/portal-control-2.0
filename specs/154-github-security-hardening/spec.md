# Spec 154: Github Security Hardening

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0044-github-security-hardening.md`

## Problema

El repo es público en plan Free, pero no usa las protecciones gratuitas que
ese plan solo otorga a repos públicos. Evidencia (API, 2026-12-13):

- `GET /vulnerability-alerts` → 404 "Vulnerability alerts are disabled";
  `automated-security-fixes` → `enabled:false`.
- `GET /code-scanning/alerts` → 404 "no analysis found": CodeQL nunca corrió.
  La detección de inyecciones depende de `grep` manual en
  `.github/workflows/ci.yml` (job `gates`).
- Existen dos rulesets sobre `main` y ninguno tiene regla `pull_request`:
  un push directo a `main` no queda bloqueado por los checks de PR.
- Sin `SECURITY.md`, templates de issue ni labeler: el reporte de
  vulnerabilidades no tiene canal privado ni los PRs se etiquetan solos.

## Alcance

Dentro:

- Activar alertas de Dependabot, auto-fixes y private vulnerability reporting
  vía API (secret scanning y push protection ya estaban `enabled`).
- CodeQL como workflow versionado (no default setup) para
  `javascript-typescript` y `actions`.
- Nightly que reusa `ci.yml` vía `workflow_call` con `full: true`.
- Ruleset único de `main` con regla `pull_request`, checks requeridos
  existentes y bypass exclusivo de la app del pin-bot.
- Dependabot solo para `github-actions`, mensual y agrupado (npm sigue
  manual por ADR-0014).
- Dependency review en PRs como gate informativo de severidad.
- Attestations de provenance + SBOM para las imágenes GHCR publicadas.
- `SECURITY.md`, plantillas de issue, labeler por paths y wiki actualizada.

Fuera (explícito):

- Version updates de npm en Dependabot (se mantiene ADR-0014).
- Merge queue (requiere repo público de organización; este es de usuario).
- Required approvals en la regla `pull_request` (mantenedor único no puede
  auto-aprobar; la regla solo fuerza el paso por PR).
- Runners self-hosted y larger runners.

## Criterios de aceptación

- [ ] AC1: Dependabot alerts y automated security fixes responden habilitados
      por API; secret scanning + push protection siguen `enabled`.
- [ ] AC2: Existe `.github/workflows/codeql.yml` válido (actionlint) que
      analiza `javascript-typescript` y `actions` en push/PR/semanal.
- [ ] AC3: `ci.yml` acepta `workflow_call` con `inputs.full` y
      `.github/workflows/nightly.yml` lo invoca en cron diario + dispatch,
      sin cambiar el comportamiento en PRs (checks `CI requerido` y
      `Wiki drift gate` intactos).
- [ ] AC4: Queda un único ruleset sobre `refs/heads/main` con reglas
      `deletion`, `non_fast_forward`, `pull_request` (0 aprobaciones
      requeridas) y `required_status_checks` previos; el bypass conserva
      solo a la Integration `6190992` (pin-bot).
- [ ] AC5: `.github/dependabot.yml` solo cubre `github-actions`, mensual,
      con grupo único; sin entradas `npm`.
- [ ] AC6: `dependency-review.yml` corre en PRs con `fail-on-severity:
moderate` y resumen en el PR.
- [ ] AC7: `deploy.yml` genera provenance y SBOM attestations para los
      digests multiarch publicados, con permisos mínimos
      (`id-token: write`, `attestations: write`) solo en ese job.
- [x] AC8: Existen `SECURITY.md`, templates de issue y `labeler.yml`. El
      toggle de UI sin endpoint público (automatic dependency submission)
      se activó por navegador; validity checks y non-provider patterns no
      se ofrecen en plan Free (ausentes en API y en la UI).
- [ ] AC9: `actionlint`, `npm run spec:check` y `npm run docs:check` pasan;
      la wiki `CI-CD-y-Releases` y `Despliegue-y-Operacion` se actualizan
      en el mismo cambio.

## Restricciones

Constitución aplicable: gobernanza agéntica y ratchets intactos (sin tocar
`lint-budget.json` ni thresholds). Compatibilidad: los nombres de checks
requeridos no cambian. Rollback: revertir el PR y reponer el ruleset anterior
desde la API documentado en el plan.

## Trazabilidad

- Tests que lo probarán: actionlint + validación YAML de todos los workflows;
  `spec:check`; `docs:check`; verificación API de toggles y rulesets.
- Docs a actualizar: ADR-0044, wiki `CI-CD-y-Releases.md`,
  `Despliegue-y-Operacion.md`, `SECURITY.md`.
