# Tareas 134: Ejes Registro API

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Declarar enums de ejes y los seis campos en
      `AttendanceRecordResponseSchema` (AC1)
- [x] T2: Assertions de ejes en respuestas de registros en
      `fastify-integration/records.test.ts` (AC2)
- [x] T3: Sincronizar contrato (swagger + SDK + snapshots) con
      `api-contracts-sync` y verificar `check:sdk` (AC1, AC3)
- [x] T4: Tipar los ejes en `DailyTimeRecord` del frontend (AC3)
- [x] T5: Correr puertas backend, `validate:ci:coverage` frontend y
      raíz; nota en ADR-0038 (AC4)
