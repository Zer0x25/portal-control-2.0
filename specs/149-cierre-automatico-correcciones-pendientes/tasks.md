# Tareas 149: Cierre Automatico Correcciones Pendientes

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Escribir tests de integración del cierre automático con pendientes dentro/fuera del corte (AC1, AC2, AC3, AC4)
- [x] T2: Implementar expiración atómica batch en `applyAccountingAutoClosure` con auditoría por solicitud (AC1, AC3, AC5)
- [x] T2b: Barrido sanador cuando `applied=false` y conteo en el resultado/mensaje del endpoint (AC4)
- [x] T3: Verificar que aprobar en período cerrado sigue con `RECORD_LOCKED` (AC6, suite existente)
- [x] T4: Tipos frontend del conteo y nota en el flujo de correcciones
- [x] T5: `spec:check`, `docs:check`, checks backend/frontend
- [x] T6: Corte efectivo rolling en `timeUtils` + elegibilidad del seeder (AC7)
- [x] T7: Barrido público `expireLockedPendingCorrections` y sanado al fin de la siembra en job/Phase 1 (AC8)
