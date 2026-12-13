# ADR-0046: Allowlist del auto-audit, denegaciones y socket selectivo

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x

## Contexto

Tras el P0 (spec 155/ADR-0045), la extensión Prisma seguía auto-auditando
todo modelo no ignorado: cualquier mutación nueva por el cliente extendido
generaba una fila automática aunque el servicio ya auditara manual. El
inventario por modelo mostró además que la auto-auditoría es la **única**
cobertura de `ShiftPattern` (`logShiftPatternChange` sin callers en
`backend/src/services/auditService.ts`, mientras `shiftService` muta por el
cliente extendido), por lo que eliminarla no era opción sin red. En paralelo,
las denegaciones 403 del guard (`guard.ts`) y las exportaciones del log no
dejaban rastro, y el evento de socket `auditLog:created` obligaba al frontend
a invalidar indicadores ante cualquier fila (login, configuración, etc.).

## Decisión

1. **Allowlist explícita.** La extensión solo emite autoría automática para
   `auditAutoModels` (`TimeRecord`, `Employee`, `ShiftPattern`,
   `AssignedShift`, `CorrectionRequest`, `LeaveRecord`, `ShiftReport`,
   `MeterReading`) y nunca para `auditIgnoredModels`. El resto de los modelos
   depende de su audit manual, que el inventario demostró presente
   (usuarios, feriados, notas, reportes programados, matriz RBAC, tablas de
   auth). La ejecución envuelta en transacción directa no cambia.
2. **Denegaciones y exportaciones como eventos de seguridad.** El guard
   registra `PERMISSION_DENIED` (SECURITY/WARNING/BLOCKED) solo para usuarios
   autenticados, incluidos los cortes por MFA; la exportación del log
   registra `AUDIT_EXPORT` con actor, formato, filtros y conteo (JSON).
3. **Socket con categoría.** La proyección para visores de auditoría es
   `{changed:true, category?}` — whitelist estricta, sin details — y el
   frontend solo invalida `recordIndicators` ante `CTRL_HOURS` (o payload
   sin categoría, por compatibilidad).

## Alternativas consideradas

1. Eliminar el auto-audit por completo y exigir manual en todo — descartada:
   dejaría sin cobertura a `ShiftPattern` y a cualquier ruta extendida no
   inventariada; la allowlist conserva la red donde el manual no es universal.
2. Enriquecer el `details` automático con diff sanitizado de args — descartada
   en este alcance: riesgo de filtrar secretos (password hashes, PINs) y
   costo de volumen; el valor forense ya lo aportan las filas manuales.
3. Filtrar denegaciones solo en el handler de errores global — descartada:
   el error 403 del guard no distingue permiso intentado ni motivo (MFA vs
   permiso), y el guard es el único punto con ambos datos.

## Consecuencias

Positivas:

- Superficie de auto-audit acotada y auditable: un modelo nuevo no genera
  filas hasta entrar explícitamente en la lista.
- Trazabilidad de intentos de acceso denegados y de quién se llevó el log.
- Menos tráfico inducido por socket en visores (sin refetch de indicadores
  ante eventos no horarios).

Negativas / costos aceptados:

- Un futuro writer extendido sobre modelo fuera de la lista sin audit manual
  no dejará fila: la lista exige revisión al agregar modelos (es la intención).
- `logShiftPatternChange` sigue sin callers; la cobertura descansa en la
  allowlist, deuda menor registrada en la spec 156.
- Precedente menor: el payload de socket crece en un campo (`category`).

## Referencias

- `specs/156-auditoria-generacion-p1/spec.md` — criterios AC1–AC5 e inventario.
- `backend/src/services/db.ts` — `auditAutoModels` / `auditIgnoredModels`.
- `backend/src/platform/fastify/permissions/guard.ts` — `PERMISSION_DENIED`.
- `backend/src/modules/realtime/application/eventPolicy.ts` — proyección.
- ADR-0045 (spec 155) — P0 del que esta decisión es continuación.
