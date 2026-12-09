# Spec 124: Permisos RBAC (matriz rol × permiso, híbrida código + BD)

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-09
- ADR relacionado: `docs/adr/0036-permisos-rbac.md`

## Problema

Los permisos se expresan hoy como listas de roles escritas a mano y dispersas:
`User.role` es el único mecanismo (`backend/prisma/schema.prisma:417`, enum de
7 valores, con `Archivado` —un estado— mezclado como si fuera rol). No existe
ningún catálogo de permisos ni modelo rol↔permiso: hay **83 chequeos de rol
inline en 27 archivos backend** (p. ej. `supervisor`/`writer`/`punchAllowed`
en `backend/src/modules/records/http/routes.ts:41-62`, `admin` en
`backend/src/modules/admin/http/routes.ts:16-19`, `WRITE_ROLES` en
`backend/src/modules/leaves/http/routes.ts:9-16`) y **43 en el frontend**
replicados en `App.tsx` (~20 `requiredRoles`), `sidebarMenu.ts` y hooks. La
jerarquía lineal `ROLE_HIERARCHY` (frontend) no representa roles
incomparables (`Fiscalizador` lee auditoría total sin escribir; `Reloj_Control`
escribe marcajes sin auditar). Resultado: dar un permiso puntual exige crear
un rol y tocar N archivos en dos paquetes; las credenciales (contraseña+MFA,
PIN kiosco, better-auth) no participan en ninguna matriz; y dos copias de la
lógica de sesión por rol conviven en `AuthService.ts` y `sessionAdapter.ts`.

## Alcance

Dentro:

- Catálogo único de permisos atómicos `recurso:acción` definido en código
  (tipado), con metadatos (descripción, categoría, `requiresMfa`) y mapping
  por defecto rol→permisos **equivalente a la matriz vigente** extraída de las
  rutas de los 18 módulos HTTP.
- Resolver de permisos efectivos con interfaz única y dos fuentes conmutables
  por entorno (`PERMISSIONS_SOURCE=code|db`, default `code`): el código es la
  fuente versionada; la BD guarda las asignaciones efectivas editables.
- Modelo BD: `Permission`, `Role`, `RolePermission`, `UserRoleAssignment` +
  backfill desde `User.role` + seed idempotente desde el catálogo.
- Guard factory backend `requirePermission(...)` reutilizado por todos los
  módulos; `AuthUser.permissions` resuelto en autenticación, sin cambiar el
  contrato del JWT.
- API de administración de la matriz (`GET/PUT /api/admin/permissions*`)
  protegida por el permiso `permissions.manage` (solo `Super_Administrador`),
  con auditoría del diff (antes/después) vía servicio de auditoría existente y
  revisión global (`PermissionRevision`) que invalida cachés; protección del
  último `Super_Administrador` efectivo.
- Frontend consume permisos efectivos (login/me): rutas, sidebar y acciones
  por permiso, no por rol.
- Política de realtime (`eventPolicy`) derivada de permisos, no de sets de
  roles literales.
- Test guardián (ratchet): toda ruta protegida declara permiso; todo permiso
  del catálogo está asignado o marcado como no asignado a propósito.

Fuera (explícito):

- ABAC por área/sucursal (ámbito `propio|área|todo`): el filtrado por
  propietario actual en services se mantiene; queda como evolución posterior.
- Cambios en la matriz vigente: la Fase 1 es comportamiento-idéntica. Exigir
  MFA en permisos sensibles vía `requiresMfa` se activa en una tarea posterior
  explícita, no de golpe en la migración de guards.
- Eliminar el enum `UserRole` ni `User.role`: se conserva por compatibilidad
  (expand) y como rol primario; `Archivado` deja de ser rol asignable en UI,
  su retiro del enum es migración contract posterior.
- SSO/SCIM, roles de better-auth, permisos por usuario individuales
  (overrides deny/grant por usuario): la unidad de asignación es el rol; un
  usuario puede tener varios roles asignados.
- Rediseño de login, sesiones o PIN kiosco: solo se modela el permiso
  `kiosk.punch` para el token de kiosco.

## Criterios de aceptación

- [ ] AC1: Existe un catálogo único en código con cada permiso
      `recurso:acción`, su descripción/categoría y `requiresMfa`; ningún
      string de permiso suelto fuera del catálogo (verificado por test).
- [ ] AC2: Given un usuario autenticado sin el permiso de una ruta When
      intenta la acción Then recibe 403; con el permiso, el guard lo deja
      pasar (unit del guard factory + integración por módulo representativo).
- [ ] AC3: Equivalencia inicial: para cada rol vigente
      (`Super_Administrador`, `Administrador`, `Supervisor`, `Reloj_Control`,
      `Fiscalizador`, `Usuario`) el conjunto de permisos por defecto reproduce
      las listas actuales de cada módulo (snapshot test rol×permiso; la tabla
      de extracción vive en `plan.md`).
- [ ] AC4: Migración Prisma expand-only crea `Permission`, `Role`,
      `RolePermission`, `UserRoleAssignment` y `PermissionRevision`; backfill
      asigna a cada usuario el rol DB espejo de su `User.role`; el seed es
      idempotente (doble ejecución sin duplicados) y aplica con `DIRECT_URL`.
- [ ] AC5: Con `PERMISSIONS_SOURCE=db`, quitar un permiso a un rol en BD hace
      efecto en la próxima request (sin re-login) tras el bump de revisión;
      con `code`, la BD se ignora. Si la BD está vacía, el resolver cae a los
      defaults del catálogo y registra error (fail-safe: nunca deniega todo
      ni concede todo).
- [ ] AC6: Solo quien tenga `permissions.manage` puede leer/modificar la
      matriz vía API/UI; identificarse a sí mismo no permite dejar a la
      instalación sin ningún `Super_Administrador` efectivo (400 si el cambio
      eliminara al último); cada cambio guarda en auditoría actor, rol,
      permiso, antes y después.
- [ ] AC7: El frontend recibe los permisos efectivos del usuario y usa el
      permiso (no el rol) para mostrar rutas/menú/acciones; un usuario sin el
      permiso ve la UI restringida aunque su rol legacy estuviera en una lista
      antigua.
- [ ] AC8: Los permisos marcados `requiresMfa` exigen `mfaEnabled` cuando la
      tarea de activación esté hecha; mientras tanto el catálogo los declara
      y un test fija cuáles son sensibles sin cambiar respuestas actuales.
- [ ] AC9: `eventPolicy` de realtime entrega eventos de auditoría solo a
      roles con `audit.read`, de supervisión solo a roles operacionales
      equivalentes, y eventos propios al dueño; sin sets de roles literales.
- [ ] AC10: El token de kiosco (PIN) solo satisface `kiosk.punch`: cualquier
      otra ruta protegida responde 403 con ese token.
- [ ] AC11: CI falla si una ruta protegida nueva no declara permiso, si un
      permiso se usa sin estar en el catálogo, o si cambia la matriz por
      defecto sin actualizar el snapshot.
- [ ] AC12: `npm run validate:ci` (backend y frontend), `check:sdk` tras
      regenerar contratos, `npm run test:api:integration` y
      `npm run preflight -- --pr` en verde.

## Restricciones

- Constitución III (PgBouncer): DDL y seed con `DIRECT_URL`; la resolución de
  permisos en runtime usa una sola consulta batch por request (o caché por
  revisión), nunca N+1 en bucles (Bolt Journal).
- Seguridad (Sentinel Journal): sin interpolación en SQL crudo; la matriz es
  superficie privilegiada — `permissions.manage` nunca se concede por defecto
  a ningún rol salvo `Super_Administrador`, y la API admin ya exige ese rol
  hoy; la protección del último superadmin es invariante.
- Compatibilidad: `User.role` y el JWT no cambian de forma en esta spec;
  `AuthUser` gana `permissions?: string[]` opcional. Rollback operativo =
  `PERMISSIONS_SOURCE=code` (las tablas quedan inertes) + revert del deploy;
  la migración es expand-only (sin DROP), reversible con contract posterior.
- ADR-0015: imports Prisma desde `backend/src/generated/prisma/client`.
- better-auth permanece dormido por defecto; el resolver DB aplica a la ruta
  legacy (única activa por defecto).

## Trazabilidad

- Tests: unit del catálogo/snapshot (AC1, AC3, AC11), unit del guard factory
  (AC2), integración Fastify rol×ruta por módulo migrado (AC2, AC5, AC10),
  seed/backfill idempotente (AC4), API de matriz (AC6), frontend por permiso
  (AC7), eventPolicy (AC9).
- Docs: `docs/adr/0036-permisos-rbac.md`, flujo de gobernanza
  (`docs/flows/gobernanza-auditoria-mantenimiento-y-seeding.md` si aplica),
  página de wiki `Autenticacion-y-Seguridad` (matriz resumida + enlace).
