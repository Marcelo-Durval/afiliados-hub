#!/bin/sh
set -e

PB_DIR="${PB_DIR:-/pb/pb_data}"
mkdir -p "$PB_DIR"

# superusuário do painel /_/ (o SaaS Hub usa para backups nativos)
if [ -n "${PB_ADMIN_EMAIL:-}" ] && [ -n "${PB_ADMIN_PASSWORD:-}" ]; then
  echo "[afiliados] garantindo superuser ${PB_ADMIN_EMAIL}"
  pocketbase superuser upsert "${PB_ADMIN_EMAIL}" "${PB_ADMIN_PASSWORD}" --dir "$PB_DIR" || true
fi

echo "[afiliados] aplicando migrations"
pocketbase migrate up --dir "$PB_DIR" --migrationsDir /pb/pb_migrations || echo "[afiliados] aviso: migrate up falhou ou já estava aplicado"

exec pocketbase serve \
  --http="0.0.0.0:8090" \
  --dir="$PB_DIR" \
  --migrationsDir=/pb/pb_migrations \
  --hooksDir=/pb/pb_hooks \
  --publicDir=/pb/pb_public
