# Primeros Pasos

Objetivo: tener Portal Control corriendo en local con PostgreSQL en Docker y backend/frontend en el host.

## Requisitos

- Node.js 26.13.x (`.nvmrc`; `fnm use` o `nvm use`).
- npm 11+.
- Docker Engine con el plugin Compose (`docker compose version`).
- Git.
- En WSL, clonar dentro del filesystem Linux (`/home/...`), no en `/mnt/c/...`.

## 1. Clonar e instalar

```bash
git clone https://github.com/Zer0x25/portal-control-2.0.git
cd portal-control-2.0
npm ci
npm --prefix backend ci
npm --prefix frontend ci
```

`npm ci` en la raíz instala Husky y las herramientas de los hooks. Backend y frontend tienen sus propios lockfiles.

## 2. Configurar `backend/.env`

```bash
cp backend/.env.example backend/.env
```

Edita como mínimo:

- `JWT_SECRET`: valor aleatorio de al menos 32 bytes. Sin él el backend aborta.
- `DATABASE_URL` y `DIRECT_URL`: por defecto apuntan a `localhost:5433/pweb3_dev`.
- `ALLOWED_ORIGINS`: incluye `http://localhost:5173`.
- `BETTER_AUTH_ENABLED=false` para el flujo legacy por defecto.

Para generar un secreto:

```bash
openssl rand -hex 32
```

## 3. Base de datos local

```bash
npm run dev:up
```

Esto levanta PostgreSQL 18.4 en `localhost:5433` con autenticación SCRAM-SHA-256. El volumen se conserva entre reinicios; `npm run dev:down` detiene el contenedor sin borrar datos.

Primera vez:

```bash
cd backend
npx prisma generate
npm run db:migrate:deploy
npx prisma db seed
cd ..
```

## 4. Arrancar el entorno

```bash
npm run dev
```

El comando asegura PostgreSQL y arranca en paralelo:

| Servicio    | URL                              |
| :---------- | :------------------------------- |
| Frontend    | <http://localhost:5173>          |
| API Fastify | <http://localhost:4000>          |
| Swagger UI  | <http://localhost:4000/api-docs> |
| Storybook   | <http://127.0.0.1:6006>          |

`Ctrl+C` detiene backend, frontend y Storybook.

## 5. Verificar

```bash
curl http://localhost:4000/api/health
curl http://localhost:4000/api/health/ready
```

Ambos deben responder `200`. El detalle incluye estado de base de datos y tiempo de respuesta.

## Problemas comunes

| Síntoma                                      | Causa probable                     | Solución                            |
| :------------------------------------------- | :--------------------------------- | :---------------------------------- |
| `JWT_SECRET environment variable is not set` | Falta `backend/.env` o la variable | Definir `JWT_SECRET` y reiniciar    |
| `ECONNREFUSED 5433`                          | PostgreSQL no está arriba          | `npm run dev:up`                    |
| `Unsupported engine`                         | Node distinto de 26.13             | `fnm use` / `nvm use`               |
| Vite no recarga o Docker lento en WSL        | Proyecto en `/mnt/c`               | Mover a `/home/...`                 |
| `Prisma Client not generated`                | Falta codegen                      | `cd backend && npx prisma generate` |

## Siguiente

- [Desarrollo Local](Desarrollo-Local.md) para comandos, tests y staging.
- [Arquitectura y Stack](Arquitectura-y-Stack.md) para entender los servicios.
