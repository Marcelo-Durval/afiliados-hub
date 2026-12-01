#!/usr/bin/env bash
# PocketBase local para desenvolvimento (npm run pb). Em outro terminal: npm run dev.
# Sem WAHA/Shopee reais, rode também `node tests/mock-servicos.mjs` e exporte:
#   SHOPEE_API_URL=http://127.0.0.1:8787/graphql WAHA_URL=http://127.0.0.1:8787 WAHA_API_KEY=chave-waha
# (credenciais da Shopee falsa: App ID 123 / Secret segredo)
set -euo pipefail
cd "$(dirname "$0")/../pocketbase"
export TZ="${TZ:-America/Sao_Paulo}"
exec "${PB_BIN:-pocketbase}" serve --dev --http=127.0.0.1:8090 --dir=pb_data \
	--migrationsDir=pb_migrations --hooksDir=pb_hooks --publicDir=../build "$@"
