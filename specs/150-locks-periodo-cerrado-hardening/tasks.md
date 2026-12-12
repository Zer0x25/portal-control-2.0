# Tareas 150: Locks Periodo Cerrado Hardening

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Tests rojos de resolve/save bajo lock, umbral cron, corte efectivo, retroceso (AC1, AC2, AC3, AC4, AC6)
- [x] T2: Lock contable + re-chequeo en `resolveAnomaly` y `saveRecord`; mapeo 403 en flows (AC1, AC2)
- [x] T3: Cron/punch sin mutar bloqueadas + umbral por pauta batch (AC3)
- [x] T4: Corte efectivo en `ConfigService.get` + lock inicial del seeder alineado (AC4)
- [x] T5: Cierre diario idempotente con fecha Chile y validación fuera de la tx (AC5)
- [x] T6: Guard anti-retroceso del lock manual (AC6)
- [x] T7: `isRecordLocked` en listado de correcciones + UI Aprobar deshabilitado (AC7)
- [x] T8: Suite completa, preflight, docs de flujos (AC8)
