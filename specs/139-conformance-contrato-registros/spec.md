# Spec 139: Conformance Contrato Registros

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-10
- ADR relacionado: N/A (deuda P3 de la serie 129–138)

## Problema

Las respuestas de registros emiten claves que el contrato OpenAPI no declara
(y viceversa, nada lo detecta). Inventario sobre `AttendanceRecordResponse`
(schema) vs la fila Prisma que propagan por spread `enrichRecord`, save y resolve:
sin declarar viajan `createdAt`, `updatedAt`, `deletedAt`,
`entradaLatitude/Longitude`, `salidaLatitude/Longitude` (campos públicos
legítimos) **y** `integrityHash`, `integrityPrevHash`, `integrityAlgo`,
`integrityVersion`, `integrityCheckedAt` (internos de la cadena de integridad,
ya expuestos en cada payload sin ningún consumidor frontend:
grep en `frontend/src` sin resultados fuera de tests). Es el drift inverso al
de la spec 134: antes los ejes viajaban sin declarar; ahora también viajan
metadatos sensibles sin declarar, y ningún test compara runtime contra
contrato.

## Alcance

Dentro:

- Declarar en `AttendanceRecordResponseSchema` los campos públicos faltantes:
  `createdAt`, `updatedAt`, `deletedAt`, `entradaLatitude`,
  `entradaLongitude`, `salidaLatitude`, `salidaLongitude` (opcionales,
  nullable donde aplica).
- Dejar de emitir los campos internos de integridad en respuestas de
  registros: helper de strip en `TimeRecordService` aplicado en
  `enrichRecord` (lista, punch, resolve-anomaly, detalle de auditoría) y en
  el retorno de `saveRecord` (fila cruda). La verificación de integridad
  sigue disponible en su endpoint dedicado.
- Test de conformancia en `fastify-integration/records.test.ts`: las claves
  de save, lista (ítem y envelope), punch (`record` y envelope) y
  resolve-anomaly son subconjunto de las declaradas en `swagger.json`.
- Regenerar contrato con el runbook `api-contracts-sync` (swagger + SDK +
  snapshots de contrato).

Fuera (explícito):

- Exportaciones (`/api/records/export` suma `employeeRut`): contrato de
  archivo, no `AttendanceRecordResponse`; se documenta y no se toca.
- Otros recursos con payloads propagados por spread (KPI, dashboard): la
  conformancia se acota a registros, que es donde el inventario es conocido.
- Cambiar el endpoint de verificación de integridad o los DTOs de governance.

## Criterios de aceptación

- [x] AC1: Given `AttendanceRecordResponse`, When se regenera el contrato,
      Then declara además `createdAt`, `updatedAt`, `deletedAt` y las
      lat/long de entrada/salida, y **no** declara ningún campo
      `integrity*`; `check:sdk` pasa sin drift.
- [x] AC2: Given save, lista, punch y resolve-anomaly, When se ejercitan en
      la suite aislada, Then ninguna respuesta incluye claves `integrity*`
      y todas las claves emitidas están declaradas en `swagger.json`
      (assertion de subconjunto en el test de conformancia).
- [x] AC3: Given las suites backend (unit, schemas, api-integration) y
      frontend (`check` + jsdom tras regen del SDK), Then pasan sin
      errores nuevos; ningún consumidor frontend leía los campos retirados.
- [x] AC4: Given las puertas de raíz (`lint:budget`, `spec:check`,
      `docs:check`, `preflight`), Then todo pasa sin errores nuevos.

## Restricciones

Retirar `integrity*` del payload es un cambio de contrato visible pero sin
consumidores en el repo (verificado por grep); el endpoint
`/api/records/integrity/verify` conserva su contrato. Los campos declarados
son opcionales porque no todos los caminos emiten todos (p. ej. `deletedAt`
solo en filas soft-deleted). Rollback: revertir el commit restaura la
emisión previa.

## Trazabilidad

- Tests: conformancia en `records.test.ts`; snapshots regenerados.
- Specs previas: 134 (ejes declarados), 132 (status computado).
