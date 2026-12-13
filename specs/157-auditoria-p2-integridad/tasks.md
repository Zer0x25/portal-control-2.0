# Tareas 157: Auditoría P2 — integridad y particionado

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Spec + ADR-0047 (AC1–AC5)
- [x] T2: M1 hash-chain (columnas, helper SQL, backfill, trigger, verify) + superficie TS `verifyAuditChain` y snapshot (AC1, AC2)
- [x] T3: Trigger de dominio con diff acotado en UPDATE (AC3)
- [ ] T4: M2 particionado mensual + `ensure_audit_partitions()` en rotación (AC4)
- [ ] T5: Validación completa + verificación en staging (conteos, cadena ok, tamper en tx, partición del mes) (AC5)
