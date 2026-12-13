# Tareas 152: Wiki sin deriva (actualización automática)

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: actualizar prosa de `Operacion-de-Tiempo.md` (ejes, multi-tramo,
      umbrales por pauta, marcación sin fricción, correcciones bloqueadas)
      desde specs 129–148 y dominio (AC1, AC2)
- [x] T2: actualizar `Autenticacion-y-Seguridad.md` (cierre contable 149–150),
      `Personas-Permisos-y-Feriados.md` (alcance de `ON_LEAVE`),
      `Administracion-y-Gobernanza.md` (corte efectivo, expiración) (AC1–AC3)
- [x] T3: actualizar `KPIs-Reportes-y-Comunicaciones.md` (operational,
      `PUNCH_REJECTED`, multi-tramo, centro de correos 151),
      `Backend-y-API.md` (ejes, `employeeRut`, jobs por pauta),
      `Frontend-y-UI.md` (bandeja, explicación, filtros, configuración)
      (AC2, AC3)
- [x] T4: enlazar runbook de despliegue con restore drill en
      `Despliegue-y-Operacion.md` y documentar la anti-deriva en
      `CI-CD-y-Releases.md` y `Home.md` (AC3, AC7)
- [x] T5: implementar `scripts/wiki-drift.cjs` (clasificación, gate PR,
      reporte `--since-last-wiki`, generados) con tests `node:test` (AC4, AC5)
- [x] T6: markers + regeneración de la tabla de flujos desde
      `docs/flows/_index.md`; verificar idempotencia (AC5)
- [x] T7: cablear CI (`Gates`: frescura de generados + test del tooling; job
      `Wiki drift gate` con bypass por label) y workflow `wiki-drift.yml`
      de PR automático en `main` (AC6, AC7)
- [x] T8: ADR-0042 y scripts npm/preflight/template (AC6)
- [x] T9: validación completa de lo tocado: wiki/docs/spec checks, tests del
      script, Prettier y estructura de workflows (AC8)
