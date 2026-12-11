# ADR-0039: La anomalía no bloquea la marcación

- Estado: Aceptado
- Fecha: 2026-12-11
- Autores: zer0x

## Contexto

El flujo principal de marcación quedaba bloqueado por reglas de orden:
la fila en anomalía se seleccionaba como jornada actual y el guard
anti-duplicado impedía cualquier entrada nueva ese día
(`backend/src/services/PunchService.ts`), y los umbrales planos de 12h/14h
(`backend/src/domain/attendanceRules.ts`) ignoraban la pauta del turno,
convirtiendo turnos nocturnos legítimos en anomalías permanentes. Evidencia
y escenarios en `specs/141-marcacion-sin-friccion/spec.md`.

## Decisión

1. La anomalía es una **marca para revisión**, nunca una compuerta: con la
   jornada cerrada o anómala, una nueva entrada siempre crea un registro
   nuevo (segundo tramo del día si hace falta). Una anomalía abierta solo se
   toca para cerrarla con salida forzada.
2. Los umbrales de exceso y auto-cierre se calculan contra la pauta del
   turno: `max(12, scheduledHours+2)` y `max(14, scheduledHours+4)`. Sin
   pauta se conservan los defaults históricos 12/14.
3. La jornada abierta de un día anterior tiene prioridad sobre la fila de
   hoy ante una salida (turno nocturno); el auto-cierre nunca descarta una
   salida forzada.

## Alternativas consideradas

1. Mantener bloqueos y resolver anomalías solo por supervisor — descartada:
   es la fricción reportada; el trabajador presente debe poder marcar.
2. Reabrir la misma fila anómala (borrar salida/entrada) — descartada:
   destruye trazabilidad e integridad sellada.
3. Umbrales absolutos mayores (ej. 16h/18h fijos) — descartada: no distinguen
   un turno de 8h excedido de uno nocturno de 12h legítimo.

## Consecuencias

Positivas:

- El flujo de marcación nunca queda atrapado por estado previo; la revisión
  de anomalías sigue existiendo como tarea de supervisión.
- Turnos nocturnos pauteados cierran limpios; el exceso real se detecta
  contra su propia pauta.

Negativas / costos aceptados:

- Puede haber dos filas del mismo empleado/día; su agregación en KPI y
  asistencia diaria queda para una Fase C separada (spec 141, fuera de
  alcance).
- Un exceso grave queda registrado con salida (anomalía) en vez de
  auto-cerrado sin salida: se acepta porque preserva el hecho real del
  marcaje.

## Referencias

- `specs/141-marcacion-sin-friccion/spec.md` — escenarios AC1–AC9.
- `backend/src/services/PunchService.ts` — selección, guard y umbrales.
- `backend/src/domain/attendanceRules.ts` — helpers de umbral por pauta.
