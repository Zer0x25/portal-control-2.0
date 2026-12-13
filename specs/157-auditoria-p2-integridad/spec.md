# Spec 157: Auditoría P2 — hash-chain, particionado mensual y triggers con diff

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0047-auditoria-p2-integridad.md`
- Predecesores: spec 155 (P0), spec 156 (P1)

## Problema

`audit_logs` no tiene evidencia de integridad: a diferencia de `time_records`
(hash + prev_hash + verificación), cualquier escritura directa puede editar o
borrar filas de auditoría sin dejar rastro detectable, y el endpoint
`verify-integrity` solo verifica marcajes. Además, el trigger SQL de
`time_records`/`employees`/`system_configs` guarda la fila `old`/`new`
completa en cada UPDATE (en la BD local esas filas son el 96 % de la tabla y
la causa de sus 23 MB), y la tabla crece sin particiones: la retención de 5
años de `CTRL_HOURS` con `deleteMany` degradará sobre una tabla única.

## Alcance

Dentro:

- **Hash-chain en `audit_logs`:** columnas `integrity_hash` /
  `integrity_prev_hash` / `integrity_algo` / `integrity_version` espejando
  `time_records`. El hash lo computa un constraint trigger diferido al
  commit con función plpgsql compartida (`audit_chain_hash`) para **todas**
  las vías de inserción (manual vía `auditService`, auto-audit de la
  extensión y triggers de dominio), serializado con `pg_advisory_xact_lock`
  solo en el tail del commit. Backfill de filas existentes en la misma
  migración.
- **Verificación:** función SQL `verify_audit_chain()` que sigue los enlaces
  `prev_hash` por segmentos (anchors tolerantes a la purga por retención),
  detecta mismatch de contenido, forks y ciclos. `auditService.verifyAuditChain()`
  la expone, `verifyFullChainIntegrity` la corre junto a la de marcajes y el
  resultado queda en el snapshot de estado de integridad.
- **Triggers con diff:** en el `UPDATE` del trigger de dominio solo se guardan
  los campos efectivamente cambiados (`old`/`new` recortados +
  `changedFields`); updates solo-secreto (pin) o sin cambios no dejan fila.
- **Particionado mensual:** conversión de `audit_logs` a tabla particionada
  por rango de `timestamp` (PK `(id, timestamp)`, mismos índices), partición
  default, función `ensure_audit_partitions()` invocada en cada rotación
  (mes actual ±1/+2). La retención por categorías sigue con `deleteMany`
  (ahora partición-local).

Fuera (explícito):

- Rol DB append-only (`REVOKE UPDATE/DELETE`): la app conecta como
  `postgres` (dueño) en compose; requiere rol separado de infraestructura —
  queda como follow-up documentado en el ADR, no se simula.
- Detach de particiones como mecanismo de purga: la retención es por
  categoría dentro del mismo mes, así que ninguna partición "expira" completa
  hasta pasados 5 años; el detach no aplica al diseño de retención vigente.
- Digest anclado fuera de la BD (exportación firmada): follow-up; el ADR
  documenta que la cadena detecta edición de contenido y rotura de enlaces
  donde hay contigüidad, y que los anchors de purga son los puntos débiles
  conocidos que un digest externo cerraría.
- Limpieza del histórico (decisión del usuario, aparte).

## Criterios de aceptación

- [ ] AC1: Toda fila nueva de `audit_logs` (manual, automática o por trigger
      de dominio) tiene `integrity_hash`/`prev_hash` consistentes con la cadena;
      las filas históricas quedan backfilled en orden `(timestamp, id)`.
- [ ] AC2: `verify_audit_chain()` retorna `ok=true` sobre la cadena íntegra;
      al editar el `details` de una fila retorna `ok=false` con `broken_at` esa
      fila; al borrar un segmento intermedio la verificación reporta anchors
      nuevos sin falsos positivos de contenido en el resto.
- [ ] AC3: Un UPDATE de `employees`/`time_records` limitado a un campo genera
      fila trigger cuyo `details` solo contiene ese campo en `old`/`new` y la
      lista `changedFields`; un UPDATE solo de `pin` no genera fila trigger.
- [ ] AC4: `audit_logs` es particionada por mes: las filas nuevas caen en la
      partición de su mes, `ensure_audit_partitions()` crea las del rango
      próximo sin error en llamadas repetidas, y los conteos pre/post migración
      son idénticos.
- [ ] AC5: La suite de integración corre sobre la tabla particionada con
      cadena activa sin regresiones; en staging la cadena verifica `ok` tras el
      deploy (incluido el tamper controlado dentro de una transacción con
      rollback en el script de verificación).

## Restricciones

- Migraciones aditivas y transaccionales (índices nuevos en vez de
  `CONCURRENTLY`; la tabla particionada se reconstruye dentro de la misma
  migración M2 con copia verificada por conteo en el script de staging).
- Prisma no modela particionado: el schema refleja columnas e índices
  compuestos `(integrity_hash, timestamp)` / `(integrity_prev_hash,
timestamp)` compatibles con la tabla particionada para no generar drift.
- La función hash vive solo en SQL (los triggers de dominio insertan sin
  pasar por TypeScript); `verify_audit_chain` reutiliza la misma función.
- Rollback: revert de commits; M1/M2 son revertibles con SQL inverso manual
  (no se automatiza el down: no existe en Prisma).

## Trazabilidad

- Tests: integración `audit` (cadena ok/tamper, diff de trigger), suite
  completa sobre tabla particionada, script de staging AC5.
- Docs: ADR-0047; esta spec; `docs/flows` de gobernanza si el chequeo de
  deriva lo exige (wiki:check en CI lo dirá).
