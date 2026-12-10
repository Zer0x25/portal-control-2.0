# Tareas 136: Preflight Manifiesto Gate Integracion

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Chequeos deterministas baratos en el preflight default
      (`format:check` ambos; manifiesto + tokens en frontend) y tabla del
      skill actualizada (AC1)
- [x] T2: `vitest.integration.config.ts` acotado a `tests/integration/**`
      sin `mergeConfig` (AC2)
- [x] T3: Paso CI en `Verify backend`: PostgreSQL desechable +
      `test:integration:ci` con resumen actualizado (AC3)
- [x] T4: Reproducción stale-manifiesto (falla default) + runner acotado
      13/49 en DB fresca + puertas raíz y `--pr` (AC1, AC2, AC4)
