# Spec 127: Simulador de acceso efectivo, alertas SoD y export CSV de la matriz

- Estado: Implementado
- Autor: zer0x
- Fecha: 2026-12-09
- ADR relacionado: ADR-0036 (RBAC híbrido, specs 124–126)

## Problema

La matriz RBAC (specs 124–126) ya gobierna APIs y páginas, pero responder
«¿qué ve y qué puede hacer el rol X?» exige cruzar mentalmente tres vistas
(permisos asignados, índice de rutas y guards de página). Además, el editor
permite guardar combinaciones imprudentes sin advertencia (p. ej. quitar
`audit.read` al Fiscalizador, o dar `permissions.manage` a un rol masivo), y
no existe una forma de entregar la matriz a un auditor externo.

## Alcance

Dentro:

- **Simulador de acceso efectivo** (vista «Simulador»): elegir un rol y ver
  sus páginas (`pages.*`), sus permisos agrupados por categoría y las rutas
  accesibles (lectura/escritura, con conteo), derivados del payload vigente
  de la matriz. Si el rol simulado es el que se está editando, refleja el
  borrador sin guardar.
- **Alertas de separación de funciones (SoD)** en el editor: advertencias no
  bloqueantes calculadas sobre el borrador del rol seleccionado, visibles en
  la vista de matriz y en el modal de confirmación:
  - `permissions.manage` en un rol distinto de Super_Administrador/
    Administrador (auto-gobierno del rol).
  - Permisos sensibles (MFA) en roles no administradores.
  - `users.write`/`permissions.manage` sin `audit.read` (cambios invisibles
    en la UI de auditoría para ese rol).
  - Fiscalizador sin `audit.read` (pierde su función de fiscalización).
  - Rol sin ninguna página `pages.*` (aterrizaje por fallback de rol).
  - `records.export` sin `records.read`.
- **Export CSV** de la matriz guardada: una fila por permiso con columnas
  `permission,description,category,requires_mfa,read_routes,write_routes` y
  una columna por rol (1/0), con escape CSV correcto.

Fuera (explícito):

- Simulación por usuario individual (los roles son el eje; un usuario hereda
  los permisos de su rol).
- Persistencia o analítica de uso de permisos (P2, spec futura).
- Cambios de backend, contratos HTTP o reglas de autorización: las alertas
  son orientativas; los anti-lockout existentes siguen siendo los únicos
  bloqueos duros.

## Criterios de aceptación

- [ ] AC1: Dado un rol simulado, la vista Simulador lista exactamente sus
      permisos guardados (o el borrador si es el rol en edición), sus páginas
      `pages.*` y las rutas cuyo permiso requerido intersecta su conjunto,
      separando lectura de escritura.
- [ ] AC2: Las rutas sin permiso declarado se cuentan aparte como accesibles
      a todo usuario autenticado (o públicas), sin inflar el conteo por permiso.
- [ ] AC3: Dado un borrador con `permissions.manage` en un rol no
      administrador, el editor muestra la alerta SoD correspondiente en la vista
      y en el modal de confirmación, y aun así permite guardar.
- [ ] AC4: Dado un borrador sin `audit.read` teniendo `users.write` (o rol
      Fiscalizador sin `audit.read`), se muestra la alerta de punto ciego de
      auditoría; un rol administrador completo no genera alertas falsas por
      estas reglas.
- [ ] AC5: El CSV exportado tiene una fila por permiso del catálogo, columnas
      por rol con 1/0 según la matriz guardada, y escapa comas/comillas de las
      descripciones.
- [ ] AC6: Sin cambios de backend ni de contratos: `check:sdk` y las suites
      existentes siguen verdes.

## Restricciones

Constitución I–V. Solo frontend: reutiliza el payload existente de
`GET /api/admin/permissions/matrix`. Rollback: revertir el PR (sin datos ni
migraciones involucrados).

## Trazabilidad

- Tests: `usePermissionMatrixController.test.ts` (funciones puras nuevas:
  simulación, SoD, CSV) y stories de `PermissionMatrixView`.
- Docs: `docs/flows/gobernanza-auditoria-mantenimiento-y-seeding.md` §5 y
  wiki `Autenticacion-y-Seguridad.md`.
