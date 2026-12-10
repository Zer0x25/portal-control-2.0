# Tareas 133: Fase4c Retirar Adaptador Legacy

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Migrar los writes Prisma de `tests/fastify-integration` y
      `backend/scripts/create_test_record.ts` a ejes (incl. patches de
      `seedRecord` y caso de adulteración de integridad) (AC1, AC2)
- [x] T2: Migrar los writes, `where` y assertions de filas crudas en
      `tests/integration` a ejes (AC1, AC2)
- [x] T3: Retirar el adaptador legacy de `backend/src/services/db.ts`
      (`prismaDirect` como alias plano) (AC1, AC3)
- [x] T4: Verificar scan en cero y correr `check`, `test:unit`,
      `test:integration`, `test:api:integration`, lint budget,
      `spec:check`, `docs:check` y `preflight` (AC2, AC4)
- [x] T5: Cerrar trazabilidad en ADR-0038 y spec 132 (AC5)
