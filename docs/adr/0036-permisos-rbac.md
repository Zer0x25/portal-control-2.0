# ADR-0036: Permisos RBAC híbridos (catálogo en código + asignaciones en BD)

- Estado: Aceptado
- Fecha: 2026-12-09
- Autores: zer0x

## Contexto

La autorización vive hoy en `User.role` (enum único,
`backend/prisma/schema.prisma:417`) y en listas literales de roles repetidas
en cada módulo: 83 chequeos inline en 27 archivos backend
(`backend/src/modules/records/http/routes.ts:41-62`,
`backend/src/modules/admin/http/routes.ts:16-19`,
`backend/src/modules/leaves/http/routes.ts:9-16`) y 43 en el frontend
(`frontend/src/App.tsx` con ~20 `requiredRoles`, `sidebarMenu.ts`,
`frontend/src/utils/mappings.ts:101-118` con una jerarquía lineal que no
representa roles incomparables como `Fiscalizador` frente a `Reloj_Control`).
No existe `Permission` ni catálogo alguno. Añadir o quitar un permiso
puntual obliga a editar N archivos en dos paquetes y a re-probar matriz por
revisión manual; nadie puede responder "¿qué puede hacer el rol X?" sin leer
todos los guards. Además conviven tres credenciales (contraseña+MFA, PIN
kiosco, better-auth) sin que ningún permiso modele su fortaleza.

## Decisión

1. Se adopta RBAC con permisos atómicos `recurso:acción` (p. ej.
   `records.write`, `audit.read`, `permissions.manage`). El **catálogo** de
   permisos y sus defaults por rol viven en código, tipados y revisados por
   PR, como única fuente versionada de la matriz inicial — equivalente a la
   vigente (spec 124, AC3).
2. Las **asignaciones efectivas** rol→permiso y usuario→rol viven en BD
   (`Permission`, `Role`, `RolePermission`, `UserRoleAssignment`,
   `PermissionRevision`), sembradas desde el catálogo y editables en runtime
   por `Super_Administrador` vía API/UI auditada (híbrido). Un resolver con
   interfaz única lee de código o de BD según `PERMISSIONS_SOURCE`
   (default `code`); si la BD está vacía cae a los defaults del catálogo
   (fail-safe, jamás fail-open).
3. La autorización se expresa con `requirePermission(...)` en backend y por
   permiso efectivo en frontend; el enforcement es siempre el backend.
   `User.role` y el formato del JWT se conservan (expand): `AuthUser` suma
   `permissions?: string[]` resuelto por request. `Archivado` deja de ser
   rol asignable (es estado de cuenta).
4. Todo cambio de matriz: solo con `permissions.manage`, con diff
   antes/después en auditoría, bump de `PermissionRevision` (caché por
   revisión, efecto en la próxima request sin re-login) y protección del
   último `Super_Administrador` efectivo.
5. Los permisos sensibles se declaran `requiresMfa` en el catálogo; el PIN
   de kiosco se acota al permiso `kiosk.punch`.

## Alternativas consideradas

1. Solo catálogo en código (sin BD) — descartada: era la opción "refactor",
   pero se requiere ajustar la matriz en operación sin deploy.
2. Solo BD sin catálogo en código — descartada: deriva entre BD y código,
   lockout si la BD llega vacía o corrupta, y cambios de seguridad sin
   revisión por PR.
3. Mantener roles con jerarquía lineal (nivel ≥ N) — descartada: los roles
   reales son incomparables; la jerarquía ya forzó excepciones ad-hoc
   (`punchAllowed` niega a `Supervisor` y `Fiscalizador` pero admite a
   `Usuario`).
4. ABAC completo (políticas por área/propietario desde el día 1) —
   descartada por alcance: el filtrado por dueño en services se conserva y
   el ámbito por área queda como evolución posterior sobre los mismos
   átomos de permiso.

## Consecuencias

Positivas:

- Una sola definición auditable de "quién puede qué", consultable como tabla.
- Cambios puntuales de matriz sin crear roles ni tocar código (runtime), con
  diff auditado y revisión por PR para el catálogo base.
- Migración incremental por módulo con equivalencia verificada por tests;
  rollback operativo inmediato vía `PERMISSIONS_SOURCE=code`.
- Frontend deja de duplicar conocimiento de roles.

Negativas / costos aceptados:

- Nueva superficie privilegiada (`permissions.manage` + API de matriz) que
  exige protección del último superadmin y auditoría cuidadosa.
- Doble fuente potencial (código/BD): mitigada porque el código define el
  universo de permisos y los defaults, y un test guardián falla ante drift.
- Costo de resolver permisos por request: mitigado con una consulta batch y
  caché invalidada por `PermissionRevision`.
- `User.role` convive con `UserRoleAssignment` durante la transición
  (expand-and-contract diferido).

## Referencias

- `specs/124-permisos-rbac/` — spec, plan y tareas (AC1–AC12).
- `backend/prisma/schema.prisma:417` — enum `UserRole` actual.
- `backend/src/modules/records/http/routes.ts:41-62` — guards locales tipo.
- `backend/src/modules/leaves/http/routes.ts:9-16` — roles por ruta tipo.
- `frontend/src/utils/mappings.ts:101-118` — roles y jerarquía actual.
- `docs/adr/0015-prisma-7-driver-adapters.md` — imports Prisma 7.
