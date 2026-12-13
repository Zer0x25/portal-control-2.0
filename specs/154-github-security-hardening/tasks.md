# Tareas 154: Github Security Hardening

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: activar toggles de seguridad vía API (alertas, auto-fixes, private
      vulnerability reporting) y verificarlos (AC1)
- [x] T2: crear `codeql.yml` + `dependency-review.yml` + `labeler.yml` (+
      config) y labels nuevos vía API (AC2, AC6, AC8)
- [x] T3: `workflow_call.inputs.full` en `ci.yml` y nuevo `nightly.yml` (AC3)
- [x] T4: consolidar ruleset de `main` con regla `pull_request` y borrar el
      duplicado (AC4)
- [x] T5: `dependabot.yml` solo github-actions mensual agrupado (AC5)
- [x] T6: attestations de provenance + SBOM en `deploy.yml` (AC7)
- [x] T7: `SECURITY.md` y plantillas de issue (AC8)
- [x] T8: ADR-0044 y actualización de wiki CI/CD + despliegue (AC9)
- [x] T9: actionlint + `spec:check` + `docs:check` en verde (AC3, AC9)
