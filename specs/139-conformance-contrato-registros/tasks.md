# Tareas 139: Conformance Contrato Registros

Spec: `./spec.md`. Plan: `./plan.md`.

Reglas: una tarea = un PR revisable o un commit. Cada tarea cita su AC.

- [x] T1: Declarar campos públicos faltantes en
      `AttendanceRecordResponseSchema` y strip de campos `integrity*` en
      `TimeRecordService` (AC1, AC2)
- [x] T2: Test de conformancia runtime↔swagger en `records.test.ts`
      (save, lista, punch, resolve) (AC2)
- [x] T3: Sincronizar contrato (swagger + SDK + snapshots) y verificar
      `check:sdk` (AC1, AC3)
- [x] T4: Puertas backend completas + frontend tras regen + raíz (AC3, AC4)
