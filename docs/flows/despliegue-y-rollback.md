# Despliegue y rollback

Procedimiento operativo de producción, verificado en los despliegues 8.49.1, 8.50.1 y 8.51.0. La decisión de arquitectura del pipeline vive en [ADR-0013](../adr/0013-ci-pr-full-deploy-main-gates.md).

- Host: `zer0x-a1`
- Repo en el servidor: `/srv/server.prod/repos/portal-control-2.0`
- Contenedores: `portal-control-20-{db,pgbouncer,backend,frontend,gateway}-1`
- Backups: `~/backups/` en el servidor

## Despliegue normal (release)

1. **Cambios en `main`**: cada feature entra por PR con CI verde. release-please abre/atualiza el PR `chore(main): release X.Y.Z`.
2. **Merge del PR de release**: dispara el tag `vX.Y.Z` y el workflow de CD, que construye las imágenes exactas, corre el gate de staging (Playwright funcional) sobre esas imágenes, publica en ghcr y un bot pinea los digests en `compose.yaml` con el commit `chore(deploy): pin validated image digests`.
   - No desplegar un tag cuyo CD haya fallado en el gate: sin pin de digests no hay imágenes publicadas (pasó con `v8.50.0`).
3. **Esperar el pin**: en `main` debe existir el commit de pin posterior al merge del release. Ese commit es la referencia desplegable.
4. **Backup previo en el servidor** (obligatorio):

```bash
mkdir -p ~/backups
docker exec portal-control-20-db-1 sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > ~/backups/portal-pre-vX.Y.Z-AAAAMMDD.dump
docker exec -i portal-control-20-db-1 pg_restore --list < ~/backups/portal-pre-vX.Y.Z-AAAAMMDD.dump > /dev/null && echo "backup OK"
```

5. **Actualizar y levantar**:

```bash
cd /srv/server.prod/repos/portal-control-2.0
git pull --ff-only
docker compose pull backend frontend gateway
docker compose up -d --wait --wait-timeout 240
```

El entrypoint del backend ejecuta `prisma migrate deploy` al arrancar: no se corren migraciones a mano.

6. **Verificar**:

```bash
docker exec portal-control-20-gateway-1 wget -qO- http://127.0.0.1/api/health
docker compose ps
docker compose logs backend --since 3m 2>&1 | grep '"level":50'
```

Esperado: health 200 con DB OK, todos los contenedores healthy y sin errores nuevos en logs (conocido y tolerado: el registro histórico `MISSING-EMP-1001-2026-12-08` de integridad rota, consecuencia aceptada de la spec 132). Smoke funcional mínimo: login, una marcación de prueba si hay empleado controlado y las pantallas nuevas de la release.

## Rollback solo de imágenes (sin migración destructiva)

Si el problema es de código y el esquema no cambió entre releases:

```bash
cd /srv/server.prod/repos/portal-control-2.0
git log --oneline --grep="pin validated"   # ubicar el pin de la release anterior
git checkout <pin-anterior> -- compose.yaml
docker compose pull backend frontend gateway
docker compose up -d --wait --wait-timeout 240
```

## Rollback con restauración de base de datos

Si hubo migración destructiva o corrupción de datos, restaurar el dump previo al deploy:

1. Detener la escritura de la app (backend/frontend/gateway), dejando `db` y `pgbouncer` arriba.
2. Dump de seguridad del estado actual (por si el restore sale mal), con el mismo comando del paso 4.
3. Restaurar sobre la base productiva:

```bash
docker exec -i portal-control-20-db-1 sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; pg_restore -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges' \
  < ~/backups/portal-pre-vX.Y.Z-AAAAMMDD.dump
```

4. Volver los pins al commit de la release del dump (`git checkout <pin> -- compose.yaml`), refrescar la vista de KPIs si aplica (`REFRESH MATERIALIZED VIEW monthly_employee_kpis;`) y levantar el stack.
5. Verificar health y logs como en el paso 6 del despliegue.

## Evidencia: restore drill 2026-12-11

El backup `portal-pre-v8.51.0-20261211.dump` (122K, sha256 `03349a381b7d7efefe47911e507276fb028b8b9d3e3b2a958a34810bd7608083`) se restauró en un PostgreSQL 18.4 desechable local (tmpfs, `--no-owner --no-privileges`, exit 0) y se destruyó el contenedor al terminar. Conteos restaurados vs producción: migraciones 28 (última `20261211120000_kpi_matview_dia_multitramo`), `time_records` 7 (5 no eliminadas), empleados 2, usuarios 3, filas de matview 2 — todos idénticos. `audit_logs` difirió solo por los 9 eventos de mantenimiento escritos en producción después de tomado el dump. El procedimiento de restore quedó probado de punta a punta.
