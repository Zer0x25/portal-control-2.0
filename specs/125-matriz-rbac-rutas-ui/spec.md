# Spec 125: Matriz RBAC v2 — rutas por permiso y editor intuitivo

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-09
- ADR relacionado: ADR-0036 (matriz RBAC híbrida; esta spec no lo modifica, lo hace legible)

## Problema

La matriz RBAC de la spec 124 es administrable, pero no es comprensible sin leer código:

- La UI (`PermissionMatrixView.tsx`) es una lista plana de 55 checkboxes por categoría:
  la clave técnica (`records.integrityVerify`) domina visualmente y la descripción va
  en letra chica. No hay buscador, filtros, contadores ni acciones por categoría.
- El modal de confirmación pega las claves crudas separadas por comas
  (`"Se agregan: records.write, users.delete, …"`), ilegible para diffs grandes.
- **El vínculo permiso → rutas HTTP no existe en ninguna API.** El payload de
  `GET /api/admin/permissions/matrix` trae permisos y roles, pero no qué rutas
  habilita cada tilde. Esa información vive solo en los guards de cada módulo
  (`requirePermission("records.write")` en 18 archivos), invisible para el admin.
- El guard factory devuelve un closure anónimo sin metadata (`guard.ts`), así que ni
  siquiera el proceso puede enumerar qué permiso exige cada ruta registrada,
  pese a que `buildFastifyApp` ya captura un `routeManifest` vía `onRoute`.

## Alcance

Dentro:

- Índice de rutas derivado en runtime: método + URL + permisos requeridos,
  capturado desde los guards reales (sin lista manual duplicada en el catálogo).
  Incluye rutas públicas y solo-autenticadas para evidenciar vacíos.
- `routes[]` aditivo en el payload de la matriz (contrato retrocompatible).
- Vista inversa de solo lectura "Rutas": ruta, método clasificado (Ver/Escribir),
  permiso requerido y roles habilitados según la matriz vigente.
- Editor intuitivo: descripción primero, clave secundaria, rutas por permiso
  expandibles, buscador, filtros (lectura/escritura/sensibles MFA), contadores
  por rol y categoría, activar categoría completa, diff visible en línea y
  modal de confirmación con descripciones agrupadas.

Fuera (explícito):

- Cambiar permisos, roles o defaults del catálogo (eso es ADR-0036/spec 124).
- Editar permisos desde la vista de rutas (la edición sigue en el editor por rol).
- Persistir el índice de rutas en BD (es estado en memoria del proceso).
- Reemplazar la verificación testática por roles residuales (spec 124).

## Criterios de aceptación

- [ ] AC1: Given una ruta registrada con `requirePermission("records.write")` o `requireAnyPermission(...)`, When se construye la app, Then el índice de rutas contiene `{method, url, permissions}` derivado en runtime de los guards, sin lista manual en el catálogo ni en el frontend.
- [ ] AC2: Given rutas públicas y solo-autenticadas, When se consulta el índice, Then se distinguen (`permissions: []` con `authenticated: false|true`) para evidenciar dónde no se exige permiso.
- [ ] AC3: Given `GET /api/admin/permissions/matrix` (BD sembrada o fallback a código), When responde, Then el payload incluye `routes[]` junto a `source`, `permissions` y `roles`, y cada permiso permite derivar sus roles habilitados en el cliente.
- [ ] AC4: Given el editor de matriz, When el admin busca o filtra (Todos/Lectura/Escritura/Sensibles MFA), Then solo se muestran los permisos coincidentes (por descripción, clave o ruta) y cada permiso muestra su descripción primero, su clave secundaria y sus rutas expandibles.
- [ ] AC5: Given un rol seleccionado, Then la UI muestra el conteo `X de N` del rol y `X/Y` por categoría, con acción "activar toda la categoría" visible solo con `permissions.manage`.
- [ ] AC6: Given cambios en el borrador, Then el diff se marca en línea (agregado/quitado) antes de guardar y el modal de confirmación lo presenta con descripciones humanas agrupadas y conteo de rutas afectadas, nunca con claves pegadas por comas.
- [ ] AC7: Given la vista "Rutas", Then se listan todas las rutas con método clasificado Ver (GET) / Escribir (resto), permiso requerido (o "Solo autenticado"/"Pública") y roles habilitados según la matriz vigente, con buscador propio.
- [ ] AC8: Sin regresión de seguridad: GET sigue exigiendo `permissions.read`, PUT sigue exigiendo `permissions.manage` + MFA (guarda `requirePermission`), y sin `permissions.manage` la UI es solo lectura (checkboxes deshabilitados).
- [ ] AC9: Stories de `PermissionMatrixView` en verde con fixture que incluye `routes`, `validate:ci` de backend y frontend en verde, `check:sdk` sin drift y preflight `--pr` aprobado antes del PR.

## Restricciones

- Sin migración de BD: el índice es estado en memoria del proceso, reconstruido en cada `buildFastifyApp`.
- Contrato aditivo: `routes[]` no elimina ni renombra campos existentes del payload.
- Sin `any` en `src/` (ratchet del repo); el tipado de hooks etiquetados se lee defensivamente.
- Rollback: revertir los commits de la spec; no hay datos escritos por esta funcionalidad.

## Trazabilidad

- Tests: unitarios de etiquetado de guards e índice, `permissionMatrixService` con `routes`, integración Fastify (matriz incluye rutas reales del manifest), controller/view frontend, stories.
- Docs a actualizar: `specs/125-matriz-rbac-rutas-ui/` (esta spec), flujo de gobernanza y wiki `Autenticacion-y-Seguridad.md` si el texto vigente deja de ser exacto.
