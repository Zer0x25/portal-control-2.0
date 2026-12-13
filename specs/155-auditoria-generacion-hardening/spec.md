# Spec 155: Endurecer la generación de auditoría (anti-duplicado, taxonomía y retención)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-13
- ADR relacionado: `docs/adr/0045-auditoria-generacion-hardening.md`

## Problema

La auditoría se genera desde tres fuentes sin política única (manual en
`auditService.log`, automática en la extensión Prisma `backend/src/services/db.ts`
y triggers SQL), y los datos de staging/local muestran duplicados y ruido:
`USER_CREATE` existe 165 veces como manual `OPERATIONS` y 165 como automático
`USER_MGMT` por el mismo evento; la rotación se auto-audita sus propios
`deleteMany` (282 filas); las categorías se definen en tres lugares que no
coinciden (`SEGURIDAD` vs `SECURITY`, tipos frontend sin `SHIFT_MGMT`);
categorías como `SHIFT_MGMT`/`SYSTEM_ERROR` no tienen regla de retención y
nunca purgan; y hay acciones con texto libre (`EMPLEADO_ESTADO_CAMBIADO:
Archivado`) que rompen el filtro exacto por acción.

## Alcance

Dentro:

- Política anti-duplicado: donde el flujo ya audita manual y rico, la mutación
  corre con `skipTrigger` (patrón `withoutTriggers` de employees) en vez de
  generar además la fila automática de la extensión.
- Bookkeeping fuera de la auto-auditoría: `Session`, `MonthlyEmployeeStats`
  ignorados; `rotateAuditLogs` entero bajo `skipTrigger`.
- Taxonomía cerrada en una constante backend compartida por escritores,
  extensión Prisma, retención y tipos frontend; `SEGURIDAD` deja de producirse
  (pasa a `SECURITY`) y queda como alias legado solo para purga/lectura.
- Retención declarativa y completa: buckets desde la política única más
  catch-all para categorías desconocidas/`null`; `cleanup` manual respeta el
  piso legal de 5 años para `CTRL_HOURS`.
- Acciones sin texto libre: estado/tipo de marcaje solo en `details`.
- Higiene de escritura: fin del `console.error` en `auditService.log` (logger
  estructurado + contador de fallos) e índice `(action, timestamp DESC)`.

Fuera (explícito):

- Limpieza del histórico ya emitido (decisión del usuario: se hará limpieza
  completa de DB aparte).
- Hash-chain o append-only para `audit_logs` (P2), particionado (P2),
  allowlist invertida del auto-audit (P1), coalescing del socket (P1),
  triggers con diff acotado (P2).

## Criterios de aceptación

- [ ] AC1: Given un alta/edición de usuario o feriado vía API, When el flujo
      persiste, Then existe exactamente la fila manual (`OPERATIONS`) y ninguna
      fila automática duplicada (`USER_MGMT`/`CONFIG` por el mismo evento).
- [ ] AC2: Given una corrida de `rotateAuditLogs`, When ejecuta sus
      `deleteMany`, Then no genera filas `*_DELETEMANY` automáticas; `Session` y
      `MonthlyEmployeeStats` están en `auditIgnoredModels`.
- [ ] AC3: Toda escritura de auditoría usa una categoría de `AUDIT_CATEGORIES`
      (verificable por tipos); ninguna ruta produce `SEGURIDAD` nueva; el tipo
      frontend `AuditLogCategory` refleja la taxonomía canónica más el legado.
- [ ] AC4: `rotateAuditLogs` purga según la política declarativa (5 años
      `CTRL_HOURS`, 3 meses administración, 2 meses infraestructura) y cualquier
      categoría desconocida o `null` mayor a 3 meses; `cleanup(m)` nunca borra
      `CTRL_HOURS` con menos de 5 años.
- [ ] AC5: No se producen acciones con texto libre: estado de empleado y tipo
      de marcaje viajan en `details` (`newStatus`, `action`) con acción constante
      (`EMPLEADO_ESTADO_CAMBIADO`, `MARCAJE_EXITOSO`).
- [ ] AC6: Un fallo al escribir auditoría manual no usa consola, incrementa el
      contador exportado de fallos y registra error estructurado; existe el índice
      `(action, timestamp DESC)` en schema, migración y BDs aplicadas.
- [ ] AC7: En staging reconstruido, crear/borrar un usuario temporal y correr la
      rotación no produce filas automáticas nuevas de esos tipos (verificación con
      conteos antes/después).

## Restricciones

- Sin cambio de contrato HTTP: `category` sigue siendo string libre en
  `AuditLogQuerySchema`; solo cambian valores producidos (`SEGURIDAD` →
  `SECURITY` en filas nuevas).
- Migración aditiva (solo índice); rollback = revertir commits + `DROP INDEX`.
- Constitución: tipos estrictos sin `any` nuevo en `src/`, logger estructurado
  (sin `console.*` en producción), batch sin N+1, commits convencionales sin
  emojis.

## Trazabilidad

- Tests: `dbConnectionPool` (ignorados), `userFlows` (withoutTriggers),
  `maintenanceRotation` (retención/catch-all, piso cleanup), `employeeFlows`
  y punch (acciones constantes), `auditService` (contador/logger).
- Docs: ADR-0045; esta spec.
