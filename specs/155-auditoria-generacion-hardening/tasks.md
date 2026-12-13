# Tareas 155: Endurecer la generación de auditoría

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Spec + ADR-0045 (AC1–AC7)
- [ ] T2: Anti-duplicado users/holidays/`ensureEmployeeUser`, `rotateAuditLogs` bajo `skipTrigger`, ignorar `Session`/`MonthlyEmployeeStats` (AC1, AC2)
- [ ] T3: Taxonomía cerrada (`auditCategories.ts`), writers `SECURITY`, frontend alineado, retención con catch-all y piso legal en `cleanup` (AC3, AC4)
- [ ] T4: Acciones constantes `EMPLEADO_ESTADO_CAMBIADO` y `MARCAJE_EXITOSO` (AC5)
- [ ] T5: `logger` + contador de fallos en `auditService.log`; índice `(action, timestamp DESC)` con migración (AC6)
- [ ] T6: Validación completa (check/test:unit backend, check frontend, lint-budget, docs:check) y verificación en staging con asserts (AC7)
