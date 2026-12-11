# Spec 148: Explicación al trabajador

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-11
- ADR relacionado: ADR-0039/0040 (semántica de marcación sin fricción).

## Problema

El portal del trabajador muestra la etiqueta del estado ("En Jornada", "Ausente") y las marcas del historial, pero no explica el porqué: un día puede figurar ausente, con anomalía, en colación incompleta o con permiso sin que el trabajador sepa qué significa ni qué sigue. La explicación debe derivarse de los ejes que ya viajan en cada registro (`phase`, `absenceKind`, `reviewReason`, resolución), con la misma prioridad espejo del backend.

## Alcance

Dentro:

- Util pura `explainDayState` en `recordState` (módulo liviano, solo tipos) que devuelve título + detalle en lenguaje simple desde los ejes, con fallback legacy por `status`.
- Estado actual: bajo la insignia de estado del portal, mostrar la explicación del registro relevante (abierto si existe; si no, el último registro), u omitirla mientras el estado está incierto/cargando.
- Historial mensual: una línea explicativa por registro, en la tarjeta móvil y en la celda de fecha de escritorio.

Fuera (explícito):

- Cambios de backend, contrato o SDK: la derivación es 100% cliente.
- Explicar correcciones solicitadas (ya tienen su propio historial con motivos).
- Cambiar la semántica de estados ni los textos de los botones de marcación.

## Criterios de aceptación

- [x] AC1: `explainDayState` cubre, con prioridad espejo (resuelto > ausencia > motivo de revisión > fase > fallback `status`): virtuales sin marcaje, cada `absenceKind`, `BREAK_INCOMPLETE`, excesos `EXCEEDED_12H/14H`, `MISSING_EXIT/ENTRY`, anomalía manual genérica, en colación, en jornada, jornada terminada y ausente sin ejes (tests unitarios).
- [x] AC2: El estado actual del portal muestra título + detalle de la explicación cuando el estado es conocido, y no la muestra mientras `isClockingStatusUncertain`.
- [x] AC3: Cada registro del historial (móvil y escritorio) muestra su línea explicativa derivada de sus ejes.
- [x] AC4: Sin registro previo, la explicación por defecto es "Sin turno asignado" con el texto de contacto a supervisor, sin afirmar una ausencia inexistente.
- [x] AC5: Gates en verde: frontend `check`/`lint`, tests focalizados (util + vista/hook del portal), `stories changed` revisado, `spec:check` y preflight `--pr`.

## Restricciones

- La vista del portal es UI-PROTECTED: esta spec es la aprobación humana para editarla solo en los puntos de AC2/AC3.
- Sin red ni backend nuevos: todo sale de los ejes ya presentes en el payload, con fallback legacy para filas cacheadas sin ejes.
- Rollback: revertir el commit; no hay datos que revertir.

## Trazabilidad

- Tests que lo probarán: `frontend/src/utils/calculations.test.ts` (util, junto a los predicados de ejes) y tests de `WorkerPortalView`/`useWorkerPortalData` existentes.
- Docs a actualizar: ninguno fuera de esta spec.
