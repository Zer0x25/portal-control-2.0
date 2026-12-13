# ADR-0047: Hash-chain SQL y particionado mensual para audit_logs

- Estado: Aceptado
- Fecha: 2026-12-13
- Autores: zer0x

## Contexto

`audit_logs` era la única tabla probatoria sin protección de integridad:
`time_records` tiene hash + prev_hash con verificación
(`timeRecordIntegrityService`), pero la evidencia de auditoría misma no —
cualquier edición directa de una fila era indetectable. La cadena no puede
vivir solo en TypeScript porque una de las tres vías de inserción son
triggers SQL (`audit_trigger_func` sobre `time_records`, `employees`,
`system_configs`) que insertan filas sin pasar por la app. Además el trigger
guardaba filas completas old/new en cada UPDATE (96 % de la tabla local) y
la tabla única sin particiones degrada la retención de 5 años.

## Decisión

1. **Hash-chain computado en la BD.** Columnas espejo de `time_records`
   (`integrity_hash`, `integrity_prev_hash`, `integrity_algo='SHA256-CHAIN'`,
   `integrity_version=1`). Una única función plpgsql `audit_chain_hash`
   canonicaliza la fila (campos con separador chr(31), `details::text` jsonb,
   `prev_hash` incluido) y la hashea con sha256. Un constraint trigger
   `DEFERRABLE INITIALLY DEFERRED` en `audit_logs` estampa al commit: toma
   `pg_advisory_xact_lock` por cadena solo en el tail de la transacción
   (nunca durante la ejecución que inserta — una versión previa con lock
   retenido hasta el commit bloqueaba a todo el sistema desde txs largas de
   seed/punch), busca la punta excluyendo filas aún sin estampar (hash no
   referenciado como prev, último por timestamp/id) y estampa
   prev/hash/algo/version **siempre**, incluso si el insert trae valores:
   ninguna vía puede falsear la cadena. El backfill histórico sigue el orden
   `(timestamp, id)`.
2. **Verificación por segmentos.** `verify_audit_chain()` sigue enlaces
   `prev_hash` desde cada anchor (genesis o fila cuyo prev ya no existe por
   purga de retención), recomputa cada hash con la misma función y reporta
   mismatch (con `broken_at`), fork ante dos hijos del mismo padre, y ciclo
   por cota de iteraciones. La purga por categorías crea anchors nuevos:
   la verificación no da falsos positivos de contenido, pero un anchor es
   un punto donde la continuidad no se puede probar sin la fila purgada —
   limitación aceptada y documentada (el cierre completo requiere un digest
   anclado fuera de la BD, follow-up).
3. **Triggers de dominio con diff.** El UPDATE del trigger guarda solo los
   campos cambiados (`changedFields` + old/new recortados); INSERT/DELETE
   conservan la fila completa (son el hecho auditado).
4. **Particionado mensual.** `audit_logs` se convierte a particiones por
   rango de `timestamp` (PK `(id, timestamp)`, índices compuestos
   compatibles con el schema Prisma para evitar drift), con partición
   default y `ensure_audit_partitions()` mensual desde la rotación. La
   retención por categorías sigue siendo `deleteMany` (partición-local);
   no se usa detach porque ninguna partición expira completa bajo la
   retención escalonada vigente.

## Alternativas consideradas

1. Hash en TypeScript en cada insert — descartada: los triggers de dominio
   insertan filas sin pasar por la app; habría dos implementaciones de la
   canonicalización y una vía sin cadena.
2. Rol DB append-only con REVOKE — descartada en este alcance: la app
   conecta como `postgres` (dueño) en compose, así que el revoke no muerde;
   exige rol separado de infraestructura (follow-up) y aun así no protege
   contra el dueño de la tabla. La cadena sí detecta la edición.
3. Detach de particiones como purga — descartada: la retención es por
   categoría dentro del mismo mes; ninguna partición queda "completa"
   expirable hasta pasados los 5 años legales.
4. Digest diario exportado como única evidencia — descartada como única
   medida (verifica tarde y grueso); puede complementar a la cadena como
   follow-up para cerrar los anchors.

## Consecuencias

Positivas:

- Editar cualquier fila histórica (details, actor, timestamp) es detectable
  por recomputo; reescribir un hash rompe el enlace del hijo siguiente
  donde hay contigüidad.
- La cadena cubre las tres vías de inserción con una sola implementación SQL.
- El volumen de filas trigger baja a los campos cambiados (en la práctica,
  updates de sellado ya se omitían; ahora también el resto parcial).
- Consultas por mes y borrados de retención ganan localidad de partición.

Negativas / costos aceptados:

- Cada commit que inserta auditoría serializa brevemente por el advisory
  lock de cadena en su tail diferido (el lock nunca se retiene durante la
  ejecución de la transacción; orden de locks consistente: cadena al final).
- Los anchors de purga son puntos donde la continuidad no es demostrable
  solo con la tabla (aceptado; follow-up: digest externo periódico).
- Prisma no modela particionado: `migrate dev` futuro puede proponer drift
  si alguien regenera desde el schema sin mirar; los índices compuestos
  declarados minimizan el riesgo y este ADR es la referencia.
- Append-only real sigue pendiente de rol DB separado (infra).

## Referencias

- `specs/157-auditoria-p2-integridad/spec.md` — criterios AC1–AC5.
- Migraciones `*_audit_chain_hash`, `*_audit_trigger_changed_only`,
  `*_audit_logs_partitioned` — implementación.
- `backend/src/services/timeRecordIntegrityService.ts` — precedente de
  canonicalización/verificación en marcajes.
- ADR-0045/0046 — política de generación de auditoría (P0/P1).
