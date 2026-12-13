# Plan 154: Github Security Hardening

Spec: `./spec.md`. Constitución: `../constitution.md`.
ADR: `docs/adr/0044-github-security-hardening.md`.

## Estrategia

1. Toggles de seguridad vía API (`gh api`): vulnerability alerts,
   automated security fixes y private vulnerability reporting. Los que la
   API ignora en Free quedaron así: automatic dependency submission se
   activó luego por navegador (Settings → Advanced Security), mientras
   validity checks y non-provider patterns ni siquiera se ofrecen en la
   UI de Free.
2. Workflows nuevos versionados en `.github/workflows/`: CodeQL
   (`build-mode: none`, queries `security-extended`), nightly que reutiliza
   `ci.yml`, dependency review y labeler con `pull_request_target` sin
   checkout del head.
3. `ci.yml` gana `workflow_call.inputs.full`: en modo full el job `changes`
   fuerza las tres áreas en `true` y se omiten `paths-filter` y
   `wiki-drift`; el resto de jobs conserva sus condiciones de PR.
4. Ruleset: se muta `main protection` (conserva bypass de la app `6190992`
   y los dos checks actuales) agregando la regla `pull_request` y se borra
   el ruleset duplicado `Protect main branch`.
5. `deploy.yml`: tras `publish-multiarch`, un paso Node extrae nombre y
   digest de cada `images.<svc>.published` del manifiesto y se emiten
   provenance + SBOM attestations (`anchore/sbom-action` con `image:`).
6. Superficie colaborativa: `dependabot.yml` solo `github-actions`,
   `SECURITY.md`, plantillas de issue y labels por paths creadas vía API.
7. Wiki: secciones nuevas en `CI-CD-y-Releases.md` (tabla de workflows) y
   `Despliegue-y-Operacion.md` (verificación de attestations).

## Archivos a tocar

| Archivo                                      | Cambio                                                   |
| :------------------------------------------- | :------------------------------------------------------- |
| `.github/workflows/codeql.yml`               | Nuevo: análisis CodeQL JS/TS + actions                   |
| `.github/workflows/nightly.yml`              | Nuevo: cron diario que llama a `ci.yml` con `full: true` |
| `.github/workflows/dependency-review.yml`    | Nuevo: gate de dependencias en PRs                       |
| `.github/workflows/labeler.yml`              | Nuevo: etiquetado automático por paths                   |
| `.github/workflows/ci.yml`                   | `workflow_call.inputs.full` + condiciones                |
| `.github/workflows/deploy.yml`               | Permisos y attestations tras publish-multiarch           |
| `.github/dependabot.yml`                     | Nuevo: solo github-actions mensual agrupado              |
| `.github/labeler.yml`                        | Nuevo: mapa path → label                                 |
| `.github/ISSUE_TEMPLATE/*`                   | Formularios bug/feature/config                           |
| `SECURITY.md`                                | Nuevo: canal de reporte privado                          |
| `wiki/CI-CD-y-Releases.md`                   | Tabla de workflows y seguridad                           |
| `wiki/Despliegue-y-Operacion.md`             | Verificación de provenance/SBOM                          |
| `docs/adr/0044-github-security-hardening.md` | Decisión permanente                                      |

## Contratos afectados

Ninguna ruta HTTP, esquema Prisma ni SDK. Solo configuración de GitHub y
nombres de checks de CI, que se preservan (`CI requerido`, `Wiki drift gate`).

## Riesgos y rollback

- `ci.yml` con `workflow_call`: si una condición queda mal, el nightly
  podría correr de más o de menos; no afecta PRs porque las ramas nuevas
  exigen `event_name == 'workflow_call'`. Rollback: quitar el trigger.
- Ruleset: agregar `pull_request` bloquea pushes directos del dueño; el
  pin-bot conserva bypass. Rollback: `DELETE` de la regla vía API o
  restaurar el ruleset anterior (ids en la evidencia del spec).
- Attestations: si el paso falla, el job `publish-arm64` queda rojo pero
  las imágenes ya están publicadas y pineadas; se puede reintentar el run.
- CodeQL/dependency-review pueden abrir alertas históricas la primera
  corrida; se triagen en la pestaña Security, no bloquean merge salvo
  dependency-review en PRs nuevos.

## Verificación

```bash
# actionlint con el pin de ci.yml (versión + sha256 verificados)
npm run spec:check
npm run docs:check
gh api repos/Zer0x25/portal-control-2.0/automated-security-fixes
gh api repos/Zer0x25/portal-control-2.0/rulesets
```
