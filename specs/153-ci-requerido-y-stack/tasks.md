# Tareas 153: CI requerido, filtro stack y guard anti-deriva

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: job agregador `CI requerido` en `ci.yml` (AC1, AC7)
- [x] T2: salida `stack`, sub-filtros de scripts y job `Stack config` (AC3, AC4)
- [x] T3: guard anti-sobrescritura en `wiki-drift.yml` + simulación local (AC5)
- [x] T4: ADR-0043, índice de ADR y wiki de CI/CD (AC6)
- [x] T5: validaciones locales (actionlint si disponible, spec/docs/wiki checks, Prettier) (AC6)
- [x] T6: sumar `CI requerido` a la ruleset `main protection` con el CI del PR en verde y verificar por API (AC2)
- [x] T7: abrir PR, esperar CI completo y mergear a `main`
- [x] T8: pinnear con token de la GitHub App dedicada en `deploy.yml`, bypass acotado en la ruleset y secretos `PIN_APP_*` (AC8)
