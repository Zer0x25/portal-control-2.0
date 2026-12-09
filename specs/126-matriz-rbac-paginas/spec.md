# Spec 126: Matriz RBAC v3 — páginas gobernadas y reglas contextuales visibles

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-09
- ADR relacionado: ADR-0036 (no lo modifica; extiende el catálogo y hace visibles sus reglas)

## Problema

La matriz de la spec 124 gobierna las APIs, pero dos superficies quedan fuera de su
gobierno, con evidencia en código:

- **Páginas por rol en el frontend.** `App.tsx` mantiene 4 guards `requiredRoles`
  residuales (Dashboard, Panel Supervisor, Comunicaciones, Portal del trabajador),
  el menú lateral compone por rol en esos mismos ítems (`sidebarMenu.ts`) y el
  redirect post-login se decide por rol (`routeUtils.getDefaultRouteForRole`).
  Resultado: un admin que reasigna permisos en la matriz **no puede** gobernar quién
  ve esas páginas; la industria (capacidades tipo WordPress/Keycloak, políticas
  únicas API+UI) deriva la visibilidad de la misma fuente que autoriza.
- **Reglas contextuales invisibles.** `PUT /api/employees/:id` y
  `PUT /api/users/:id` se registran solo-autenticadas y deciden dentro del handler
  (`employees.write`/`users.write` **o** el propio sujeto acotado). El índice de
  rutas de la spec 125 las muestra como «Solo autenticado» (permisos `[]`), lo que
  induce a error en auditoría.
- **Exports sin permiso.** `GET /api/export/calendar-pdf`, `report-pdf` y
  `report-excel` solo exigen autenticación, mientras otros exports sí tienen
  permiso (`employees.export`, `audit.export`, `importExport.export`).

## Alcance

Dentro:

- Permisos de página `pages.*` en el catálogo (defaults equivalentes a los
  `requiredRoles` vigentes) y migración de los 4 guards de `App.tsx`, el ítem de
  menú correspondiente en `sidebarMenu.ts` y el redirect por defecto
  (`routeUtils`) a decisión por permiso, sin cambiar el acceso efectivo por rol.
- Etiquetado condicional en el índice de rutas: hook factory de metadatos
  (`conditionalPermission`) para los 2 PUT con chequeo en handler; el índice
  muestra permiso + nota contextual.
- Permiso `records.export` (defaults = todos los autenticados, igual que hoy)
  aplicado a los 3 exports de reportes.
- La vista «Rutas» muestra la nota condicional cuando existe.

Fuera (explícito):

- Cambiar quién puede ver cada página respecto de hoy (salvo la salvedad SA abajo).
- Gobernar por matriz las reglas contextuales (ABAC): se **documentan** en el
  índice, no se parametrizan (motor OPA/Cedar queda fuera de alcance).
- Analítica de uso de permisos, simulador de acceso y roles jerárquicos (P1/P2).

## Criterios de aceptación

- [ ] AC1: Given cada rol legacy, When se revisan los defaults del catálogo, Then `pages.dashboard=[SA,AD,RC]`, `pages.supervisor=[SA,AD,SU]`, `pages.communications=[SA,AD,SU,RC,FI]`, `pages.workerPortal=[US,SA]` reproducen exactamente los `requiredRoles` vigentes, salvo SA en el portal (ver salvedad).
- [ ] AC2: Given `App.tsx`, sidebar y redirect por defecto, When un usuario navega, Then ninguna decisión de página depende de `requiredRoles` ni de comparaciones de rol: todo se deriva de `pages.*` vía `hasPermission`, y el fallback por rol de sesiones viejas incluye los `pages.*` equivalentes.
- [ ] AC3: Salvedad explícita: `Super_Administrador` gana `pages.workerPortal` (coherente con el invariante «SA tiene todo el staff» del catálogo); su menú y su aterrizaje no cambian.
- [ ] AC4: Given `PUT /api/employees/:id` y `PUT /api/users/:id`, When se consulta el payload de la matriz, Then sus `routes[]` muestran `employees.write`/`users.write` con nota condicional («o el propio …») y la vista Rutas la exhibe; el comportamiento de autorización no cambia (handler sigue decidiendo).
- [ ] AC5: Given los 3 exports de reportes, When un rol sin `records.export` (p. ej. token kiosco) los llama, Then responde 403; los roles autenticados actuales conservan acceso por el default `ALL_AUTH`.
- [ ] AC6: Sin regresión: la matriz sembrada suma los permisos nuevos idempotentemente (seed), el snapshot rol×permiso queda regenerado y revisado, y las suites de backend/frontend + stories están en verde.
- [ ] AC7: Staging reconstruido: el login de cada rol expone sus `pages.*` esperados y las rutas condicionadas/exports aparecen correctamente etiquetadas vía API.

## Restricciones

- Formato de clave del catálogo intacto: `recurso:acción` (un punto) — por eso `pages.<vista>` y no `page.x.view`.
- Sin migración nueva: el seed idempotente de la spec 124 inserta los permisos nuevos y sus vínculos por rol al arrancar.
- Rollback: revert de commits; las asignaciones nuevas en BD son aditivas e idempotentes.

## Salvedad aceptada

El test del catálogo exige que Super_Administrador tenga todo permiso «staff». `pages.workerPortal` es una página de aterrizaje por identidad (§ residuales spec 124); otorgarla también a SA preserva el invariante y habilita soporte, a costa de que SA pueda abrir el portal (hoy bloqueado por rol). Su menú no la muestra (la rama worker exige no tener dashboard/supervisor).

## Trazabilidad

- Tests: snapshot del catálogo regenerado, unit del hook condicional y del índice, integración de exports y PUTs contextuales, tests de `routeUtils`/sidebar/ProtectedRoute existentes actualizados, stories.
- Docs a actualizar: flujo de gobernanza §5, wiki `Autenticacion-y-Seguridad.md`.
