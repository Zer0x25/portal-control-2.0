# Portal Control

Guía de despliegue, configuración y desarrollo para **Portal Control**.

## Documentación

- [Wiki de operación](https://github.com/Zer0x25/portal-control-2.0/wiki): onboarding, arquitectura, runbooks de despliegue y mapa de flujos.
- La fuente de la wiki vive en [`wiki/`](./wiki) y se publica automáticamente al mergear a `main` (ADR-0035).
- Decisiones: [`docs/adr/`](./docs/adr/README.md). Specs: [`specs/`](./specs).

## 1. Arquitectura de Despliegue

La aplicación se despliega mediante Docker Compose (`compose.yaml`) con una topología agnóstica de infraestructura:

- **Ingress / Reverse Proxy:** Proxy inverso externo (ej. Caddy, Nginx, Traefik o Cloudflare Tunnel) conectado a la red Docker `proxy_net` apuntando al servicio `gateway`.
- **Servicios Internos:**
  - `gateway`: Gateway HTTP/Nginx de la aplicación (`nginx/Dockerfile`).
  - `frontend`: Aplicación React/Vite (`frontend/Dockerfile`).
  - `backend`: API Fastify/Node.js/Prisma (`backend/Dockerfile`).
  - `db`: PostgreSQL 18.4.
  - `pgbouncer`: Pooler de conexiones a BD en modo `transaction`.

## 2. Configuración de Entorno

### 2.1 Variables de Entorno de Producción

Las variables de entorno se inyectan mediante un archivo `.env` junto a `compose.yaml` o desde el gestor de secretos/orquestador de tu servidor:

1.  **Variables Críticas**:
    - `DB_PASSWORD`: Clave de PostgreSQL.
    - `JWT_SECRET`: Secreto para tokens (mínimo 32 caracteres).
    - `DIRECT_URL`: URL de conexión directa para migraciones Prisma.
    - `DATABASE_URL`: URL de conexión vía PgBouncer para el runtime.
    - `SEED_ADMIN_PASSWORD`: Requerido en producción con DB fresca (sin
      default desde ADR-0011; el seed falla explícito si falta).
    - `ALLOWED_ORIGINS`: Lista separada por comas. Solo esos orígenes
      tienen CORS (ADR-0011); `*` abre sin credenciales.
2.  **Opcionales**:
    - `EMAIL_*`: Configuración SMTP.
    - `PORT`: Puerto interno (default 4000).
    - `BACKUP_HOST_PATH`: Ruta persistente del host para respaldos (default `./data/backups`).
    - `UPLOADS_HOST_PATH`: Ruta persistente del host para uploads (default `./data/uploads`).

## 3. Despliegue (Docker Compose + GHCR)

1.  Usa `compose.yaml` como manifiesto principal en cualquier host con Docker Engine y el plugin Compose (`amd64` o `arm64`).
2.  GitHub Actions valida las imágenes candidatas con Playwright y publica manifests multi-arch (`linux/amd64` y `linux/arm64`) en `ghcr.io` para `backend`, `frontend` y `gateway`, pinneando los digests en `compose.yaml`.
3.  El servidor despliega usando esas imágenes preconstruidas (`docker compose pull && docker compose up -d`), sin compilar (`build:`) en producción.
4.  La red externa `proxy_net` debe existir previamente (`docker network create proxy_net`) si usas un proxy inverso externo.

### 3.1 Variables opcionales de imágenes y almacenamiento

- `BACKEND_IMAGE`: Sobrescribe la imagen pineada en `compose.yaml` (ej. `ghcr.io/zer0x25/portal-control-2-0-backend:latest`).
- `FRONTEND_IMAGE`: Sobrescribe la imagen pineada en `compose.yaml` (ej. `ghcr.io/zer0x25/portal-control-2-0-frontend:latest`).
- `GATEWAY_IMAGE`: Sobrescribe la imagen pineada en `compose.yaml` (ej. `ghcr.io/zer0x25/portal-control-2-0-gateway:latest`).
- `BACKUP_HOST_PATH`: Opcional; por defecto `./data/backups`.
- `UPLOADS_HOST_PATH`: Opcional; por defecto `./data/uploads`.

### 3.2 Flujo recomendado

1.  Cambios locales en este repo.
2.  `commit` + `push` a GitHub.
3.  GitHub Actions valida, construye, testea y publica las imágenes multi-arch en `ghcr.io`, actualizando los digests en `compose.yaml`.
4.  En el servidor de producción: `git pull` (o actualización del manifiesto) seguido de `docker compose pull && docker compose up -d`.

### 3.3 Convención de commits

Para que `release-please` pueda generar changelog, tags y releases automáticos, los commits deben seguir **Conventional Commits**:

- Formato: `tipo(scope opcional): mensaje corto`
- Ejemplo: `feat(auth): add MFA recovery flow`
- Ejemplo: `fix(employees): allow employee creation without status`
- Ejemplo: `ci(actions): split CI and CD workflows`

Tipos recomendados:

- `feat`: nueva funcionalidad
- `fix`: corrección de bug
- `docs`: documentación
- `refactor`: refactor sin cambio funcional esperado
- `test`: tests
- `build`: Docker, dependencias o empaquetado
- `ci`: workflows, pipelines y automatizaciones
- `chore`: mantenimiento menor

Cambios incompatibles deben marcarse explícitamente:

- `feat!: replace legacy employee sync model`
- o incluir `BREAKING CHANGE:` en el cuerpo del commit

## 4. Estándar de Integración

- **Red:** Conectado a `proxy_net` (externa).
- **Logs:** Configurados con rotación (10MB, max 3 archivos).
- **Persistencia:** Datos almacenados en el volumen Docker `postgres_data`.
- **Backups:** Se escriben en `BACKUP_HOST_PATH` (por defecto `./data/backups`), ruta persistente en el host fuera del ciclo de vida de los contenedores.
- **Uploads:** Los archivos cargados por la aplicación, incluido `company-policy`, deben persistirse en una ruta fija del host para sobrevivir a redeploys y recreación de contenedores.

## 5. Desarrollo Local

En el flujo diario, Docker ejecuta solo PostgreSQL. El backend Express y el frontend Vite corren en el host con recarga en caliente:

1. Crea `backend/.env` a partir de `backend/.env.example`; las URLs locales apuntan a `localhost:5433/pweb3_dev`. `JWT_SECRET` es obligatorio: sin él el backend aborta al arrancar con `CRITICAL: JWT_SECRET environment variable is not set` (ver §5.2).
2. La primera vez, inicia PostgreSQL con `npm run dev:up` desde la raíz. Luego, desde `backend/`, ejecuta `npx prisma generate`, `npm run db:migrate:deploy` y `npx prisma db seed`.
3. Para trabajar, ejecuta `npm run dev` desde la raíz. El comando inicia PostgreSQL y luego arranca backend, frontend y Storybook en paralelo; `Ctrl+C` detiene los procesos de desarrollo.
4. Abre `http://localhost:5173` (Vite redirige `/api` y `/socket.io` a `http://localhost:4000`) y `http://127.0.0.1:6006` para el catálogo Storybook.

### 5.1 Base de datos local

`compose.db.dev.yaml` publica PostgreSQL 18.4 en el puerto `5433` y conserva sus datos en un volumen Docker. `DB_USER`, `DB_PASSWORD`, `DB_NAME` y `DB_HOST_PORT` pueden cambiarse desde el `.env` de la raíz; mantén las URLs de `backend/.env` sincronizadas.

Dos particularidades de PostgreSQL 18 que ya están resueltas en el manifiesto:

- El volumen se monta en `/var/lib/postgresql`, no en `/var/lib/postgresql/data`. La imagen oficial de PG 18+ usa `PGDATA=/var/lib/postgresql/18/docker` y su entrypoint aborta si detecta el montaje heredado.
- La autenticación es `scram-sha-256` (no `md5`, que quedó deprecado en PG 18).

```bash
npm run dev:up
npm run dev:down
```

`npm run dev:down` detiene el contenedor y conserva el volumen. No uses `down -v` salvo que quieras borrar los datos locales.

### 5.2 Variables de entorno y arranque

El backend carga `backend/.env` con `node --env-file-if-exists=.env` **antes** de evaluar los módulos, no con `dotenv.config()` dentro de `src/index.ts`. El proyecto compila a CommonJS, donde TypeScript emite todos los `require` en la cabecera del archivo antes de ejecutar ninguna sentencia del módulo: un `dotenv.config()` en la línea 2 llega demasiado tarde y los módulos importados (`app` → `cryptoUtils`) se inicializan sin variables.

`--env-file-if-exists` no falla cuando el `.env` aún no existe, de modo que el arranque con una configuración por variables de entorno (Docker, CI) sigue funcionando.

Valores recomendados solo para desarrollo local, ninguno apto para producción:

| Variable                   | Desarrollo local        | Comentario                                             |
| -------------------------- | ----------------------- | ------------------------------------------------------ |
| `JWT_SECRET`               | aleatorio, ≥ 32 bytes   | Sin valor por defecto: el proceso aborta al arrancar.  |
| `DISABLE_INTEGRITY_AUDIT`  | `true`                  | Pausa la auditoría de integridad automática.           |
| `DISABLE_HOLIDAY_AUTOSYNC` | `true`                  | Pausa la sincronización de feriados (llamada externa). |
| `BACKUP_ENABLED`           | `false`                 | Los backups requieren el contenedor del servicio.      |
| `ALLOWED_ORIGINS`          | `http://localhost:5173` | Origen de Vite; añade el gateway si aplica.            |

En producción, `JWT_SECRET` se inyecta como secreto del orquestador; nunca se escribe un valor por defecto en el repositorio.

### 5.3 Staging local (ensayo del deploy de producción)

`compose.staging.yaml` replica la topología de producción (`db` → `pgbouncer` → `backend` → `frontend` → `gateway`, `NODE_ENV=production`) en tu máquina, construyendo las imágenes con los Dockerfiles de producción. Está aislado de dev y de prod: proyecto Compose `portal-control-staging`, volúmenes, red y base de datos (`pweb3_staging`) propios, sin `proxy_net` ni rutas de datos de producción.

|                  | **Dev**                                     | **Staging local**                           | **Producción**               |
| ---------------- | ------------------------------------------- | ------------------------------------------- | ---------------------------- |
| Manifiesto       | `compose.db.dev.yaml`                       | `compose.staging.yaml`                      | `compose.yaml`               |
| Proyecto Compose | `portal-control-localdb`                    | `portal-control-staging`                    | Docker Compose / orquestador |
| Imágenes         | PostgreSQL en Docker; apps en host          | build `Dockerfile` de prod                  | GHCR multi-arch por digest   |
| `NODE_ENV`       | `development`                               | `production`                                | `production`                 |
| Base de datos    | `pweb3_dev` directa (host `5433`)           | `pweb3_staging` vía PgBouncer (host `5434`) | `pweb3` vía PgBouncer        |
| Acceso           | `:5173` (Vite), `:4000` (API), `:5433` (DB) | `http://localhost:8080` (gateway)           | dominio vía proxy inverso    |
| Secretos         | defaults de dev                             | obligatorios en `.env.staging`              | `.env` o gestor de secretos  |

```bash
cp .env.staging.example .env.staging   # completar JWT_SECRET y SEED_ADMIN_PASSWORD
npm run staging:up                     # build + arranque en segundo plano
npm run staging:logs
npm run staging:down                   # conserva datos; añadir -v al comando para borrarlos
```

Notas:

- Usa siempre `--env-file .env.staging` (los scripts `npm run staging:*` ya lo hacen) para no mezclar el `.env` de dev.
- Dev y staging pueden correr a la vez: no comparten puertos ni volúmenes.
- Si `ALLOWED_ORIGINS`/`STAGING_PORT` cambian, mantenlos coherentes (el origen debe coincidir con la URL del gateway).
- Atajos de dev: `npm run dev` inicia la base, backend, frontend y Storybook; `npm run dev:up` / `npm run dev:down` controlan solo la base.

## 6. Preparación en WSL

Si vas a levantar el stack desde WSL, prepara el entorno Linux dentro de la propia distro:

1. Instala Docker Engine y el plugin de Compose en WSL, o usa la integración de Docker Desktop con la distro si ya la tienes habilitada.
2. Asegúrate de poder ejecutar `docker compose version` desde la terminal de WSL.
3. Mantén este repositorio dentro del sistema de archivos de WSL, por ejemplo en `/home/...`, no en `/mnt/c/...`, para evitar problemas de rendimiento con los bind mounts.
4. Verifica que tu usuario tenga permisos sobre Docker antes de levantar el stack.
5. Arranca el entorno local con `npm run dev` desde la raíz (PostgreSQL, Express y Vite).

### 6.1 Comprobación rápida

```bash
docker version
docker compose version
```

### 6.2 Si Docker no está disponible en WSL

En ese caso tienes dos caminos:

1. Habilitar Docker Desktop con integración WSL para la distro actual.
2. Instalar Docker Engine directamente dentro de WSL y arrancar el servicio según la configuración de tu distro.

---

## 7. 🤖 Arquitectura y Gobernanza Agéntica (Agentic Workflow)

Este repositorio implementa el estándar moderno de **desarrollo colaborativo asistido por agentes autónomos de IA** (incluyendo Google Jules, Claude Code, Cursor/Windsurf y Antigravity).

### 7.1 Ecosistema de Agentes y Automatización

```mermaid
flowchart TD
    Human["👨‍💻 Contribuidor / Tech Lead"] -->|Issue / Prompt / Review| Jules["🤖 Google Jules (Asynchronous Agent)"]
    Cron["⏰ GitHub Actions Cron"] -->|Triggers Programados| Jules
    Jules -->|Crea Branch + PR| PR["📦 Pull Request (GitHub)"]
    PR -->|Dispara| CI["⚙️ CI Completa (3 Gates + Verify, Coverage, E2E)"]
    CI -->|Feedback Diagnóstico| Jules
    CI -->|Pasa Validaciones| HumanReview["🔍 Code Review & Merge"]
    HumanReview -->|Merge a main| MainGates["⚙️ Gates en main (secretos, specs, docs)"]
    MainGates -->|Verde o Rojo| CD["🚀 Portal Control CD (GHCR)"]
```

La validación completa ocurre en el PR. En `main` solo corren los gates
de gobernanza (secretos, specs, docs) sobre el commit que se va a
publicar, porque la batería pesada ya se ejecutó sobre ese mismo
código durante la revisión del PR. El reparto, la evidencia medida y las
consecuencias están en
[ADR-0013](./docs/adr/0013-ci-pr-full-deploy-main-gates.md).

### 7.2 Estándar `AGENTS.md`

El archivo [`AGENTS.md`](./AGENTS.md) en la raíz del repositorio define la especificación canónica para agentes de IA:

- Comandos deterministas de instalación y validación (`npm ci`, `npx prisma generate`, `npm run validate:ci`).
- Restricciones de base de datos (PgBouncer en `transaction mode`, transacciones directas vía `withDirectTransaction`).
- Reglas de calidad y estilo de código.

### 7.3 Gates de CI (spec 003, ADR-0012)

Además de `verify-backend` / `verify-frontend`, cada PR/push pasa:

| Job                | Qué blinda                                                      | Cómo correrlo en local                                   |
| :----------------- | :-------------------------------------------------------------- | :------------------------------------------------------- |
| `coverage-ratchet` | La cobertura no baja (ratchet)                                  | `npm run test:coverage` en cada paquete                  |
| `docs-check`       | Sin links rotos en `docs/adr/`/`specs/`, ADR indexado, Prettier | `npm run docs:check` (raíz)                              |
| `e2e-smoke`        | El stack levanta y el login funciona                            | `npx playwright test e2e/smoke.spec.ts` (en `frontend/`) |

Umbrales de cobertura (solo suben, ver ADR-0012): backend líneas 14 / funciones 17 / ramas 8 / statements 14; frontend líneas 17 / funciones 35 / ramas 60 / statements 17.

---

_Documentación operativa y estándar agéntico - Actualizado: Octubre 2026_

## Modernización de arquitectura y runtime

Desarrollo y CI usan Node 26 (`.nvmrc`, engines y Dockerfiles). Con fnm, ejecutar
`fnm use` antes de comandos npm, o `fnm exec --using 26 npm run check`.
El backend añade `npm run check:holidays` (tipos estrictos del módulo) a `check`.

Fastify es el servidor principal. Todos los módulos usan adaptadores HTTP nativos
y casos de uso compartidos, con contratos, permisos y tipos estrictos. El runtime
integra Socket.IO y jobs. Para iniciarlo en otro puerto desde backend:
`PORT=4001 npm run dev`. Requiere conexiones de BD y JWT_SECRET.

`npm run test:fastify:integration` crea PostgreSQL 18.4 desechable y lo elimina al
terminar (requiere Docker). `npm run benchmark:fastify` compara ambos servidores
con carga HTTP y PostgreSQL real en procesos separados. Ver
[spec 008](specs/008-fastify-base-feriados/spec.md) y
[resultado de la base Fastify](specs/008-fastify-base-feriados/result.md).
La migración HTTP de auth y sus comprobaciones están en
[spec 009](specs/009-fastify-autenticacion/spec.md) y
[resultado de autenticación](specs/009-fastify-autenticacion/result.md).
La seguridad de MFA/PIN compartida se describe en
[spec 010](specs/010-auth-seguridad/spec.md) y
[resultado](specs/010-auth-seguridad/result.md): MFA bloquea cinco minutos al
quinto código incorrecto dentro de cinco minutos, con estado persistido; PIN
serializa sus fallos. Aplicar `npm run db:migrate:deploy` con `DIRECT_URL` antes
de ejecutar el código nuevo y regenerar Prisma (`npm run db:generate`).
Los DTO públicos de usuarios excluyen hashes, secretos MFA y contadores también
en eventos `user:updated`. Ver [spec 011](specs/011-usuarios-dto-publico/spec.md)
y [resultado](specs/011-usuarios-dto-publico/result.md). Usuarios comparte casos de
uso con repositorio/hash/identificador/auditoría/eventos inyectados y rutas nativas
Fastify; ver [spec 012](specs/012-fastify-usuarios/spec.md) y
[resultado de usuarios](specs/012-fastify-usuarios/result.md).
Empleados comparte list/create/update/bulk y conserva la transacción directa de
alta con usuario vinculado; Excel usa streaming tipado en ambos servidores.
Ver [spec 013](specs/013-fastify-empleados/spec.md) y
[resultado de empleados](specs/013-fastify-empleados/result.md).
Marcaciones y turnos comparten flujos puros y adaptadores HTTP; exportación de
marcaciones usa streaming CSV/XML/Excel y el plan mensual conserva transacciones
directas. Ver resultados [014](specs/014-fastify-marcaciones/result.md) y
[015](specs/015-fastify-turnos/result.md), incluidos límites y deudas del calendario.
Permisos y correcciones comparten orquestación y conservan aprobación transaccional
e idempotente. Ver [resultado 016](specs/016-fastify-permisos-correcciones/result.md)
para permisos, pruebas concurrentes y deudas de materialización/ownership.
Reportes de turno comparte list/save y exportación XLSX por streaming nativo.
Ver [resultado 017](specs/017-fastify-reportes-turno/result.md) para folios, ciclo de
vida, auditoría y límites heredados.
KPI comparte cuatro rutas y validación de rangos mediante puertos de fechas.
La proyección pública elimina PIN de overview y ausencias; ver
[resultado 018](specs/018-fastify-kpis/result.md) para caché y límites del motor.
Spec 019 añade doce rutas de correo y reportes programados con puertos compartidos, cifrado/enmascarado y pruebas sin SMTP real: [resultado](specs/019-fastify-correo-reportes-programados/result.md).
Spec 020 añade catorce rutas de medidores/notas/configs, incluidos PDF público, streaming de carga y descarga con rangos: [resultado](specs/020-fastify-datos-configuracion/result.md).
La [ruta 013–025](specs/roadmap-fastify.md) agrupa los 16 módulos posteriores
a empleados; runtime integrado y cutover completaron las últimas dos specs.
Ver [resultado y comparación](specs/006-arquitectura-mantenible/result.md) y
[spec de mantenimiento y Node 26](specs/007-stack-node26-fastify/spec.md).

Spec 021 añade cinco rutas import/export con preview Excel y descargas PDF/XLSX,
permisos y límite export compartido: [resultado](specs/021-fastify-importacion-exportacion/result.md).

Migración Fastify 022 (auditoría): [resultado](specs/022-fastify-auditoria/result.md).

Migración Fastify 023 (admin/mantenimiento): [resultado](specs/023-fastify-operaciones-admin/result.md).

El [spec 025](specs/025-fastify-cutover/spec.md) deja Fastify como servidor principal.
`npm run dev` en la raíz coordina PostgreSQL, Fastify y Vite; `npm start` en backend
y los compose arrancan el mismo runtime Fastify con Socket.IO y jobs.
`dev:fastify`/`start:fastify` son aliases compatibles.

Fastify es el único servidor HTTP. Express y su fixture de paridad, dependencias,
controllers y middleware se retiraron. Las pruebas usan Fastify nativo; el contrato
OpenAPI tiene una fuente neutral. [Detalle del retiro](specs/025-fastify-cutover/express-retirement.md).
El override compose.fastify-staging.yaml se conserva por compatibilidad; omitirlo
ya no cambia servidor.

En desarrollo se permite purgar sesiones y reiniciar; mejoras de mantenimiento
sin interrupciones y deudas de negocio quedan en el [backlog](specs/025-fastify-cutover/backlog.md).
No son pasos pendientes para terminar la migración. [Evidencia del cierre](specs/025-fastify-cutover/result.md).
