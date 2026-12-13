# Plan 157: Auditoría P2 — integridad y particionado

Spec: `./spec.md`. Constitución: `../constitution.md`.

## Estrategia

1. **M1 — hash-chain (AC1, AC2):** schema suma las 4 columnas espejo de
   `time_records` + índices compuestos `(integrity_hash, timestamp)` y
   `(integrity_prev_hash, timestamp)`. Migración: columnas → función
   `audit_chain_hash(...)` (sha256 hex sobre campos con separadores chr(31),
   `details::text` jsonb) → backfill DO en orden `(timestamp, id)` →
   `SET NOT NULL` en hash/algo/version → trigger BEFORE INSERT con
   `pg_advisory_xact_lock(hashtext('audit_logs_chain'))` y tip por
   "hash no referenciado como prev, último por (timestamp,id)" → función
   `verify_audit_chain()` que camina segmentos por enlaces detectando
   mismatch/fork/ciclo.
2. **Superficie TS (AC2):** `auditService.verifyAuditChain()` vía
   `$queryRaw` tipado; `securityAuditService.verifyFullChainIntegrity` la
   ejecuta tras la de marcajes y deja el resultado en
   `integrityStatusService` (campo `auditChain` del snapshot, aditivo).
   Tipo frontend espejo opcional.
3. **Trigger diff (AC3):** migración que reemplaza `audit_trigger_func`: en
   UPDATE calcula claves cambiadas (IS DISTINCT FROM) tras la redacción
   existente, guarda solo esas en old/new + `changedFields`, y no inserta
   fila si no cambió nada post-redacción. INSERT/DELETE sin cambio de
   semántica.
4. **M2 — particionado (AC4):** migración SQL: rename → tabla particionada
   `PARTITION BY RANGE (timestamp)` (columnas vía `LIKE ... INCLUDING
DEFAULTS`, PK `(id, timestamp)`, índices compuestos) → particiones por el
   rango existente (loop DO) + default → copia → drop vieja → recrear
   trigger de cadena → `ensure_audit_partitions()` (mes -1..+2 + default).
   `rotateAuditLogs` la invoca al inicio de cada corrida.
5. **Verificación (AC5):** integración completa sobre BD efímera ya
   particionada; script staging: conteos pre/post, cadena `ok`, tamper en
   tx con rollback detectado, inserción aterriza en partición del mes.

## Archivos a tocar

| Archivo                                                   | Cambio                                             |
| --------------------------------------------------------- | -------------------------------------------------- |
| `backend/prisma/schema.prisma`                            | 4 columnas integrity + 2 índices compuestos        |
| `backend/prisma/migrations/*_audit_chain_hash/`           | M1: columnas, helper, backfill, trigger, verify fn |
| `backend/prisma/migrations/*_audit_trigger_changed_only/` | M3: diff en `audit_trigger_func`                   |
| `backend/prisma/migrations/*_audit_logs_partitioned/`     | M2: conversión + `ensure_audit_partitions()`       |
| `backend/src/services/auditService.ts`                    | `verifyAuditChain()`                               |
| `backend/src/services/securityAuditService.ts`            | Corre verify de cadena tras marcajes               |
| `backend/src/services/integrityStatusService.ts`          | Campo `auditChain` en snapshot                     |
| `backend/src/services/maintenanceService.ts`              | `SELECT ensure_audit_partitions()` en rotación     |
| `frontend/src/types/...` (integrity snapshot)             | Campo opcional `auditChain`                        |
| Tests                                                     | Integración `audit` (cadena/tamper/diff/partición) |

## Contratos afectados

Sin cambios de rutas. El snapshot de integrity-status gana un campo aditivo
`auditChain`. Las filas de auditoría exponen las columnas integrity en JSON
de lectura (suma de campos, compatible).

## Riesgos y rollback

- Canonicalización: jsonb `::text` es determinista en PG para igual valor
  lógico; la verificación reutiliza la misma función SQL (sin duplicar en TS).
- Contención: el advisory lock serializa inserts de auditoría solo durante
  su tx (corta); deadlock improbable por orden de locks consistente
  (fila de dominio → cadena) en todas las vías.
- Particionado: Prisma no lo modela; drift futuro si alguien corre
  `migrate dev` contra el schema — mitigado con índices compuestos
  declarados compatibles y documentado en el ADR. La copia de M2 es
  transaccional: si falla, rollback completo.
- Rollback: revert de commits + SQL inverso manual (no automatizado).

## Verificación

- `cd backend && npm run check` + integración `audit` puntualmente y suite completa.
- Scripts SQL ad-hoc locales/staging: `SELECT * FROM verify_audit_chain();`,
  conteo por partición `pg_inherits`, tamper en tx+rollback.
- Rebuild staging (entrypoint aplica M1→M3→M2 en orden) + script AC5.
