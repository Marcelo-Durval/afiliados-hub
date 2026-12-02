# Afiliados Hub — um container só: PocketBase (API, hooks, cron) servindo o
# painel (SvelteKit estático em pb_public) e o encurtador /r/<código>.

# ---------- painel ----------
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY svelte.config.js vite.config.ts tsconfig.json ./
COPY src ./src
COPY static ./static
RUN npm run build && test -f build/index.html

# ---------- PocketBase ----------
FROM alpine:3.20
ARG PB_VERSION=0.38.0
ARG TARGETARCH

RUN apk add --no-cache ca-certificates unzip wget tzdata curl \
    && set -eux; \
    arch="amd64"; \
    if [ "${TARGETARCH:-amd64}" = "arm64" ]; then arch="arm64"; fi; \
    wget -O /tmp/pocketbase.zip "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${arch}.zip"; \
    unzip /tmp/pocketbase.zip -d /usr/local/bin; \
    chmod +x /usr/local/bin/pocketbase; \
    rm -f /tmp/pocketbase.zip

WORKDIR /pb
COPY pocketbase/pb_migrations /pb/pb_migrations
COPY pocketbase/pb_hooks /pb/pb_hooks
COPY --from=web /app/build /pb/pb_public
COPY deploy/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8090/api/health >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
