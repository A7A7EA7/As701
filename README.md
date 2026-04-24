# Telegram Loan-Offers Bot + Admin Dashboard

A Telegraf-based Telegram bot for sharing loan-offer links, plus a React admin
dashboard for managing the bot. Originally built on Replit; this repo can be
cloned and run anywhere with Node.js 24+ and PostgreSQL.

## What's inside

- `artifacts/api-server` — Express API + Telegraf bot (long polling)
- `artifacts/dashboard` — React + Vite admin dashboard (login, links, stats,
  broadcasts)
- `lib/db` — Drizzle ORM schema and PostgreSQL client
- `lib/api-spec` — OpenAPI spec (single source of truth for API contracts)
- `lib/api-client-react` / `lib/api-zod` — generated client hooks and zod
  schemas

## Prerequisites

- Node.js 24+
- pnpm 10+
- PostgreSQL 14+ (any reachable instance — Neon, Supabase, RDS, local, etc.)
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Quick start (local)

```bash
git clone https://github.com/A7A7EA7/As7.git
cd As7
pnpm install

# 1. Copy the env template and fill in your values
cp .env.example .env
# edit .env: set DATABASE_URL, TELEGRAM_BOT_TOKEN, ADMIN_PASSWORD

# 2. Push the database schema
pnpm --filter @workspace/db run push

# 3. Generate API client + zod schemas (only needed after editing the spec)
pnpm --filter @workspace/api-spec run codegen

# 4. Run the bot + API server (terminal 1)
PORT=8080 pnpm --filter @workspace/api-server run dev

# 5. Run the admin dashboard (terminal 2)
PORT=23183 BASE_PATH=/ pnpm --filter @workspace/dashboard run dev
```

Open the dashboard at <http://localhost:23183> and log in with the
`ADMIN_PASSWORD` you set.

## Required environment variables

See `.env.example` for the full list. The minimum:

| Name                | Where it's used        | Description                              |
| ------------------- | ---------------------- | ---------------------------------------- |
| `DATABASE_URL`      | api-server, db migrate | PostgreSQL connection string             |
| `TELEGRAM_BOT_TOKEN`| api-server (bot)       | Token from @BotFather                    |
| `ADMIN_PASSWORD`    | api-server, dashboard  | Password for the admin dashboard         |
| `SESSION_SECRET`    | reserved               | Reserved for future session-based auth   |
| `PORT`              | api-server, dashboard  | Port each service binds to               |
| `BASE_PATH`         | dashboard              | URL prefix the dashboard is served under |

When deployed on Replit, these are loaded automatically from Replit Secrets and
the workflow config — no `.env` file is needed.

## Bot owner

The bot is locked so that admin commands (`/addlink`, `/removelink`, `/stats`)
only work for the Telegram user ID hard-coded in `artifacts/api-server/src/bot.ts`
(`OWNER_ID`). Update that constant to your own Telegram numeric ID, which you
can get by messaging the bot `/myid`.

## Bot commands

- Public: `/start`, `/help`, `/myid`, `/restart`, `/contact`
- Owner-only: `/addlink`, `/removelink`, `/stats`

## Useful scripts

- `pnpm run typecheck` — full TypeScript check
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API client and
  zod schemas after editing `lib/api-spec/openapi.yaml`
- `pnpm --filter @workspace/db run push` — push Drizzle schema changes to the
  database (dev only — use proper migrations for production)

## Deployment

This repo is set up for Replit Autoscale deployment out of the box (see
`.replit`). For other platforms you'll need:

- A long-running process for `pnpm --filter @workspace/api-server run start`
  (after `pnpm --filter @workspace/api-server run build`).
- A static host serving `artifacts/dashboard/dist/public/` after
  `pnpm --filter @workspace/dashboard run build`. The dashboard talks to the
  API at `/api/*` so the static host must proxy that prefix to the api-server.
