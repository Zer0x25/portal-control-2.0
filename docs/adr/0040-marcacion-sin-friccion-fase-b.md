# ADR-0040: Fase B de marcación — colación y licencias sin bloqueo, intent explícito en UI

- Estado: Aceptado
- Fecha: 2026-12-11
- Autores: zer0x

## Contexto

Continúa ADR-0039. Persisten tres fricciones del flujo principal,
documentadas con evidencia en `specs/142-marcacion-sin-friccion-fase-b/spec.md`:
el bloqueo duro de salida con colación incompleta <60 min
(`canExitWithIncompleteBreak`), el bloqueo total de marcaje ante cualquier
licencia vigente sin distinguir tipo (`ON_LEAVE` en `PunchService`), y la
habilitación de botones de marcaje derivada solo del registro de hoy en
kiosco, panel del operador y portal del trabajador (de noche no se puede
cerrar la jornada de ayer desde el kiosco).

## Decisión

1. Salir con colación incompleta **nunca se bloquea por tiempo transcurrido**:
   la salida se registra con `reviewReason=BREAK_INCOMPLETE` y va a revisión
   solo cuando no hay pauta en snapshot (semántica histórica de la excepción).
2. El bloqueo por licencia aplica solo a ausencias de día completo
   (Licencia Médica, Vacaciones, Día Libre, normalizados con
   `deriveAbsenceKind`). Permiso Especial y Feriado no bloquean el marcaje.
3. La habilitación de botones de marcaje en la UI se deriva de la **fila
   abierta real** (hoy, ayer o en anomalía abierta sin salida), no solo del
   estado de hoy; el backend sigue siendo la autoridad de validación.

## Alternativas consideradas

1. Mantener umbral menor (ej. 15 min) — descartada: cualquier umbral duro
   vuelve a bloquear casos legítimos; la revisión posterior ya cubre el abuso.
2. Bloquear solo Licencia Médica — descartada: Vacaciones y Día Libre son
   ausencias de día completo equivalentes en planificación.
3. Ocultar siempre los botones no secuenciales — descartada: es la fricción
   misma; se habilita por fila abierta real y el backend responde con el
   motivo si la acción no procede.

## Consecuencias

Positivas:

- Ningún trabajador presente queda sin poder marcar por colación olvidada o
  por un permiso parcial.
- El turno nocturno se puede cerrar desde el kiosco; la anomalía abierta se
  puede cerrar desde cualquier superficie.

Negativas / costos aceptados:

- Más registros con `BREAK_INCOMPLETE` para revisión de supervisores.
- Un Permiso Especial de día completo ya no impide el marcaje: queda en
  auditoría y la fila materializada del permiso es reemplazada por el punch.

## Referencias

- `specs/142-marcacion-sin-friccion-fase-b/spec.md` — criterios AC1–AC9.
- `backend/src/domain/attendanceRules.ts` — `canExitWithIncompleteBreak`.
- `backend/src/services/PunchService.ts` — filtro `ON_LEAVE` por tipo.
- ADR-0039 — principio general (anomalía no bloquea) del que esta fase deriva.
