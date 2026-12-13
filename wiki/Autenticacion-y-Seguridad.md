# Autenticación y Seguridad

## Modelo de autenticación

Portal Control tiene dos caminos conviviendo:

| Camino      | Cuándo se usa                                    | Implementación                               |
| :---------- | :----------------------------------------------- | :------------------------------------------- |
| Legacy      | Por defecto (`BETTER_AUTH_ENABLED=false`)        | `AuthService` + JWT propio + `ActiveSession` |
| better-auth | Opt-in (`BETTER_AUTH_ENABLED=true`)              | Handler wildcard en `/api/auth/*`            |
| Kiosco      | Siempre disponible, independiente de better-auth | PIN de empleado + JWT de 5 minutos           |

El login legacy sigue siendo el contrato estable. better-auth está integrado como autoridad alternativa, pero el kiosco de empleados sin usuario queda fuera de ese flujo.

## Roles

| Rol                   | Nivel | Uso típico                                                |
| :-------------------- | :---: | :-------------------------------------------------------- |
| `Super_Administrador` |   5   | Administración total, gobernanza, usuarios, configuración |
| `Administrador`       |   4   | Operación amplia, configuración y personal                |
| `Supervisor`          |   3   | Planificación, personal y supervisión                     |
| `Reloj_Control`       |   2   | Marcajes, asistencia, medidores y libro                   |
| `Fiscalizador`        |   1   | Lectura de auditoría, gobernanza y control horario        |
| `Usuario`             |   0   | Portal del trabajador y calendario propio                 |
| `Archivado`           |  -1   | Sin acceso; el login se rechaza                           |

El rol `Kiosk_Employee` es efímero: identifica la sesión de kiosco de un empleado sin usuario.

### Matriz de permisos (RBAC híbrido)

Los roles no son la unidad de autorización: cada endpoint exige un **permiso** `recurso:acción` (p. ej. `records.write`, `audit.read`, `users.write`) y el rol es solo un conjunto nombrado de permisos. El modelo es híbrido:

- El **catálogo** de permisos y la matriz por defecto viven en código, versionados y revisados por PR (fuente por defecto, `PERMISSIONS_SOURCE=code`).
- Las **asignaciones efectivas** pueden editarse en runtime desde Gobernanza → Permisos (solo `Super_Administrador`, permiso `permissions.manage`): cada cambio guarda el diff en auditoría, rige de inmediato sin re-login y nunca puede dejar la instalación sin un administrador de matriz. Con `PERMISSIONS_SOURCE=db` el backend lee la matriz desde la base; si está vacía, vuelve a los defaults del código. La pantalla incluye buscador, filtros por tipo de permiso (lectura, escritura, sensibles con MFA), las rutas HTTP que habilita cada permiso y una **vista de rutas** con el permiso exigido por endpoint y los roles habilitados.
- El **índice permiso → rutas** se deriva en cada arranque desde los guards reales de Fastify (no es una lista manual): si una ruta cambia su permiso, la pantalla lo refleja sin tocar el catálogo.
- La matriz también gobierna **qué páginas ve cada rol**: los permisos `pages.*` controlan el acceso al Dashboard, el panel del Supervisor, Comunicaciones y el Portal del trabajador (rutas, menú y aterrizaje post-login salen de ahí, no de comparaciones por rol). Dos operaciones con regla contextual —cambiar la propia contraseña y el PIN de kiosco— aparecen anotadas como condicionales en la vista de rutas. Los reportes exportables exigen el permiso `records.export`. La pantalla incluye además un **simulador de acceso efectivo** por rol (qué páginas y rutas resultan de la matriz, incluso antes de guardar), **alertas de separación de funciones** al editar (por ejemplo, dar la gestión de permisos a un rol no administrador) y un **export CSV** de la matriz para auditorías externas. La pantalla también muestra el **uso real de cada permiso** (último uso y conteo, registrados por el backend): lo que lleva más de 90 días sin ejercerse se marca «Sin uso» para apoyar las revisiones periódicas de acceso.
- El **backend es la única frontera**: el frontend consume los permisos de la sesión solo para UX (rutas, menú, botones).
- **Denegaciones auditadas**: ante permiso faltante, permiso parcial o exigencia MFA incumplida, el guard registra `PERMISSION_DENIED` (`SECURITY`/`WARNING`/`BLOCKED`) con el actor autenticado, el permiso intentado, método y ruta (spec 156); un fallo de esa auditoría nunca convierte el 403 en 500.
- Permisos **sensibles** exigen además MFA habilitado en la cuenta: restaurar respaldos, resetear contraseñas, reiniciar el runtime, limpiar la base y modificar la matriz. Rollback operativo de solo esa exigencia: `PERMISSIONS_REQUIRE_MFA=false` (y en `NODE_ENV=development` no bloquea en dev local).
- El token de kiosco solo puede marcar (`kiosk.punch`) y leer las jornadas del propio empleado (`records.readOwn`); el resto responde 403.

Detalle de la decisión: ADR-0036 y spec 124 (enlaces en Referencias).

## Sesiones

| Rol                   | Duración | Sesiones concurrentes |
| :-------------------- | :------: | :-------------------: |
| `Super_Administrador` |   10 h   |          10           |
| `Administrador`       |   4 h    |           1           |
| `Supervisor`          |   1 h    |           1           |
| `Fiscalizador`        |   1 h    |           1           |
| `Reloj_Control`       |   12 h   |           2           |
| `Usuario`             | ~1.8 min |           1           |

- Las duraciones viven en `SystemConfig` (`AUTH_SESSION_DURATIONS`) y se pueden ajustar sin redeploy.
- Al superar el cupo se expulsa la sesión menos activa; la asignación de cupo e inserción ocurre bajo lock por usuario.
- `purge-sessions` y la invalidación global revocan sesiones y emiten `auth:force_logout` por Socket.IO.
- Logout normal revoca el token y elimina la sesión activa.

## MFA (TOTP)

- Solo `Super_Administrador` puede configurar y confirmar MFA.
- `POST /api/auth/mfa/setup` genera un secreto TOTP y un QR.
- `POST /api/auth/mfa/verify` confirma el primer código y activa MFA.
- `POST /api/auth/mfa/validate` completa el login cuando la cuenta tiene MFA.
- El token pendiente de MFA es de un solo uso (`jti` persistido en `verification`).
- Tras 5 códigos inválidos en 5 minutos, la cuenta queda bloqueada temporalmente.
- Los contadores se confirman antes de devolver el 401; no se pierden por el throw.

## Kiosco

- `POST /api/auth/kiosk-login` valida `employeeId` + PIN con bcrypt.
- Si el PIN es igual a los primeros 4 dígitos del RUT, la respuesta marca `mustChangePin`.
- 5 PIN inválidos bloquean al empleado (`isPinBlocked=true`); un administrador debe desbloquearlo.
- El JWT de kiosco dura 5 minutos y solo permite las acciones de marcaje.
- El throttle de login también aplica a kiosco (clave por IP + `employeeId`).

## Defensas perimetrales

| Control             | Implementación                                                                            |
| :------------------ | :---------------------------------------------------------------------------------------- |
| Secretos fail-fast  | Sin `JWT_SECRET` el proceso aborta; sin `SEED_ADMIN_PASSWORD` el seed de producción falla |
| Contraseñas         | bcrypt; cambio forzado cuando corresponde                                                 |
| Rate limit global   | 5000 requests / 15 min; admin 1000; `/api/export/*` 10                                    |
| Login / kiosco      | 5 intentos/min y bloqueo por fallos consecutivos                                          |
| MFA                 | 5 intentos / 5 min                                                                        |
| Body limit          | 1 MB; JSON inválido devuelve 400                                                          |
| CORS                | Solo `ALLOWED_ORIGINS`; `*` abre sin credenciales                                         |
| Cabeceras           | `@fastify/helmet`                                                                         |
| Proxy               | `trustProxy` de 1 salto; el gateway es el único proxy interno                             |
| Logs                | `authorization` redactado; sin tokens ni contraseñas                                      |
| Auditoría           | Logs de aplicación + triggers PostgreSQL + cadena de integridad                           |
| Cierre contable     | `accounting_lock_date` bloquea mutaciones de periodos cerrados                            |
| Escaneo de secretos | `npm run secrets:scan` en preflight y CI                                                  |

## Cierre contable

`accounting_lock_date` en `SystemConfig` define el último periodo cerrado. Los servicios que mutan registros, turnos o configuraciones validan esa fecha y devuelven `LOCK_DATE_BLOCKED` cuando corresponde. El panel de gobernanza permite disparar el cierre contable automático y consultar su estado. Detalles vigentes (specs 149–150):

- **Corte efectivo:** `GET /api/configs/accounting_lock_date` retorna el máximo entre el lock configurado y el piso rolling (un mes completo bloqueado siempre); la UI muestra el corte efectivo, no solo el configurado.
- **Sin retroceso:** fijar manualmente un lock menor al vigente (o limpiarlo) responde 400; el lock solo avanza. No existe mecanismo de reapertura: un periodo cerrado es inmutable.
- **Escrituras bajo lock:** guardar jornadas y resolver anomalías re-chequean el lock dentro de la transacción (advisory contable + re-check), de modo que un cierre concurrente no deja escrituras parciales; en periodo cerrado responden `403 RECORD_LOCKED`. El auto-cierre de turnos nunca muta jornadas bloqueadas.
- **Correcciones al cerrar:** el cierre automático es diario e idempotente (fecha de Chile) y, en la misma transacción que avanza el lock, **expira las correcciones `pending` del periodo** como `rejected` con motivo de cierre contable, auditoría por solicitud y eventos post-commit. Re-dispararlo sana las pendientes atrapadas en periodos ya cerrados; el listado de correcciones anota `isRecordLocked` para que la UI no ofrezca Aprobarlas.

## Superficie pública y sanitización

La wiki y el repositorio son públicos. Por eso:

- No se publican IPs internas, dominios productivos, credenciales ni rutas de host reales.
- `OBSERVABILITY.md` y documentos operativos se referencian sin copiar valores sensibles.
- `wiki-check` bloquea IPs privadas en las páginas.
- Los ejemplos de entorno usan marcadores, nunca secretos reales.

## Operación de seguridad

1. Ante un 429 de login, esperar el `Retry-After`; no reintentar en bucle.
2. Ante una sesión comprometida, usar `purge-sessions` o invalidar todas las sesiones del usuario.
3. Ante un PIN bloqueado, desbloquear al empleado desde personal.
4. Ante una anomalía de integridad, revisar el panel de gobernanza antes de mutar registros.
5. Ante un cambio de secreto, actualizar el orquestador y reiniciar; no hay fallback.

## Referencias

- [ADR-0004: JWT fail-fast](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0004-jwt-fail-fast.md)
- [ADR-0011: endurecimiento runtime y secretos](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0011-runtime-hardening.md)
- [ADR-0019: estado persistente de MFA y PIN](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0019-auth-mfa-pin-estado-persistente.md)
- [ADR-0031: better-auth](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0031-better-auth.md)
- [ADR-0034: renamespace de roles](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0034-renamespace-roles.md)
- [ADR-0036: permisos RBAC híbridos](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/adr/0036-permisos-rbac.md)
- [Spec 149: expiración de correcciones pendientes al cerrar](https://github.com/Zer0x25/portal-control-2.0/blob/main/specs/149-cierre-automatico-correcciones-pendientes/spec.md) y [spec 150: endurecimiento de locks de periodo](https://github.com/Zer0x25/portal-control-2.0/blob/main/specs/150-locks-periodo-cerrado-hardening/spec.md)
- [Flujo de autenticación y MFA](https://github.com/Zer0x25/portal-control-2.0/blob/main/docs/flows/autenticacion-y-mfa.md)
