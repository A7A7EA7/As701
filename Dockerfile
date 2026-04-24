# syntax=docker/dockerfile:1.7

# ---------- Base image with pnpm ----------
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate
WORKDIR /app

# ---------- Build stage ----------
FROM base AS build
# Copy the full workspace so the lockfile, manifests, and sources are all
# present for `pnpm install` and the api-server build.
COPY . .
# Allow native packages on the onlyBuiltDependencies allowlist
# (better-sqlite3, esbuild, ...) to compile / fetch prebuilt binaries.
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/api-server run build

# ---------- Runtime ----------
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=8080
# The SQLite database lives inside the persistent volume mounted at /data.
ENV DATABASE_URL=/data/bot.db

# Copy the entire built workspace. We need lib/db's source files at runtime
# so `drizzle-kit push` can create the SQLite schema on first boot.
COPY --from=build /app /app

# Persistent storage for bot.db.
VOLUME ["/data"]
EXPOSE 8080

# 1. Make sure the data directory exists.
# 2. Push the drizzle schema (creates tables on first run, no-op afterwards).
# 3. Start the bot.
CMD ["sh", "-c", "mkdir -p \"$(dirname \"$DATABASE_URL\")\" && pnpm --filter @workspace/db run push-force && exec node --enable-source-maps ./artifacts/api-server/dist/index.mjs"]
