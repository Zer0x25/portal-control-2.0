# Spec 131: Fase4 Estados Clocking Archivado

- Estado: Implementado (Fase 4a; Fase 4b = drop de columna `status`, pendiente)
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: `docs/adr/0038-simplificacion-estados-registros.md`; specs 129–130

## Problema

Quedan tres deudas de vocabulario tras las specs 129–130:

1. `ClockingStatus` tiene 9 valores con solapes: `en_jornada_post_colacion` comparte
   label UI con `en_jornada` (mappings.ts), `fuera` y `no_programado` significan
   "sin turno/sin registro" según el consumidor, y `jornada_terminada_anomalia`
   repite semántica de `terminada` + anomalía. Cada vista (kiosco, dashboard,
   portal) reimplementa los grupos con listas propias.
2. `User.role = 'Archivado'` mezcla ciclo de vida con rol: archivar un empleado
   destruye su rol real (`EmployeeService` lo sobrescribe y al desarchivar lo
   reinicia a `Usuario` con password temporal). El catálogo RBAC ya documenta que
   "Archivado es estado de cuenta, no rol" (`permissions/catalog.ts:436`).
3. El detalle diario KPI persistido en `MonthlyEmployeeStats.dailyBreakdown`
   guarda un solo string `status` por día: al bloquear el mes, la evaluación
   congelada no distingue los ejes `phase`/`absenceKind` (spec 130).

## Alcance

Dentro (Fase 4a):

- `ClockingStatus` pasa de 9 a 7 valores: `por_iniciar`, `en_jornada`,
  `en_colacion`, `terminada`, `anomalia`, `sin_turno`, `ausente`.
  Mapa: `en_jornada_post_colacion → en_jornada`;
  `jornada_terminada_anomalia → anomalia`; `fuera` y `no_programado → sin_turno`.
  Derivación única en `dayState` (backend) y espejo frontend; contrato OpenAPI y
  SDK regenerados; consumidores (kiosco, dashboard, portal, panel) actualizados.
  Se conserva `ausente` separado de `por_iniciar` porque el tablero los cuenta
  distinto (ausencia ya detectada hoy vs turno aún no iniciado).
- `User.isArchived` + `archivedAt` como ciclo de vida separado del rol:
  migración con backfill (`role='Archivado' → is_archived=true`, rol pasa a
  `Usuario` por pérdida histórica) y recreación del enum `UserRole` sin
  `Archivado`. Archivar conserva el rol real; desarchivar restaura el acceso sin
  tocar el rol. Guards de login/MFA/socket/permisos efectivo consultan
  `isArchived` (resolver devuelve `[]` para archivados). Shim de compatibilidad:
  `role: "Archivado"` en update de usuario y filtro `?role=Archivado` se traducen
  a `isArchived`.
- Snapshot mensual: `DailyMetric` persiste `phase` y `absenceKind` por día
  (versión de breakdown 3→4, invalida caché previa); los conteos de mes bloqueado
  usan `absenceKind` cuando está presente, con fallback al `status` histórico.
- Frontend: `UserRole` sin `Archivado`, formularios de usuario sin el rol
  archivado como opción, jerarquía de roles sin el falso `-1`, badge de archivado
  por `isArchived`.

Fuera (explícito):

- Dropear la columna `time_records.status` (Fase 4b): requiere traducir el filtro
  `?status=` de la API, migrar fixtures que crean registros con `status` vía
  Prisma y recalibrar el hash de integridad histórico; incremento propio (spec 132).
- Exponer `phase/absenceKind` en la API de registros (siguen internos backend).

## Criterios de aceptación

- [x] AC1: Given el contrato regenerado, Then `ClockingStatus` en backend,
      swagger y SDK contiene exactamente los 7 valores nuevos y ningún consumidor
      referencia los eliminados (`fuera`, `no_programado`,
      `en_jornada_post_colacion`, `jornada_terminada_anomalia`).
- [x] AC2: Given un empleado post-colación / sin registro / con anomalía, When se
      deriva clocking en backend y frontend, Then ambos retornan
      `en_jornada` / `sin_turno` / `anomalia` respectivamente (tests unitarios).
- [x] AC3: Given un usuario archivado por la API o por archivar su empleado,
      When intenta login, usa socket o resuelve permisos, Then se le niega acceso en
      los tres planos conservando su rol real en BD.
- [x] AC4: Given la migración aplicada sobre datos con `role='Archivado'`, Then
      el usuario queda `is_archived=true` con `archived_at` poblado y rol `Usuario`,
      y el enum `UserRole` ya no admite `Archivado`.
- [x] AC5: Given un mes bloqueado calculado con la versión nueva, When se lee el
      breakdown, Then cada día trae `phase`/`absenceKind` y los conteos de
      vacaciones/licencias coinciden con los del cálculo en vivo del mismo período.
- [x] AC6: Given `check:sdk`, checks de tipos, lint budget, unit e integración
      backend, jsdom frontend y `preflight`, Then todo pasa sin errores nuevos.

## Restricciones

Migración enum: recreación de tipo en una sola transacción con backfill previo a
la conversión (nunca dejar filas con el valor eliminado). Contrato: cambio de
enum en `ClockingStatus` y `User.role` exige regenerar swagger + SDK en el mismo
cambio (Constitución II). Sin N+1 nuevo: `isArchived` viaja en los selects ya
existentes.

## Trazabilidad

- Tests: `dayState.test.ts` (clocking), suites de auth/usuarios/empleados,
  `calculations.test.ts`, `OverviewTab.spec.tsx`, `PresentEmployeesModal.test.tsx`.
- Docs: esta spec; actualización de `docs/flows/tablero-kpis-y-supervision.md` y
  `docs/flows/marcaje-kiosco.md` en los párrafos de clocking.
