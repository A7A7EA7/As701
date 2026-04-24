# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: SQLite (better-sqlite3) + Drizzle ORM. File at `./data/bot.db` by default; `DATABASE_URL` may override the path.
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

## Project: Telegram Loan-Offers Bot + Admin Dashboard

This workspace hosts a Telegraf-based Telegram bot (cloned from https://github.com/A7A7EA7/Telegram-Bot-1.git) plus a web admin dashboard for managing it. Changes here are NOT auto-pushed to the user's GitHub repo.

### Artifacts

- `artifacts/api-server` (Express + Telegraf bot) — runs the bot via long polling and exposes `/api/admin/*` REST routes for the dashboard.
- `artifacts/dashboard` (React + Vite, served at `/`) — operator UI for the bot owner: login, stats overview, links manager, broadcast composer.
- `artifacts/mockup-sandbox` — design mockup playground (not used by end users).

### Bot specifics (`artifacts/api-server/src/bot.ts`)

- Owner-only commands locked to Telegram ID `7900265965`: `/addlink`, `/removelink`, `/stats`. Public commands: `/start`, `/help`, `/myid`, `/restart`, `/contact`.
- Inline keyboard on `/start` includes 🔄 Restart and ✉️ Contact buttons. Contact reveals support email `s7s704s7@outlook.com`.
- Persisted state lives in `artifacts/api-server/data.json`: `linkList`, `warnings`, `stats`, `knownUsers`.
- Admin helper functions exported for the REST routes: `listLinks`, `adminAddLink`, `adminUpdateLink`, `adminRemoveLink`, `adminResetClicks`, `adminGetStats`, `adminBroadcast`.

### Admin REST API

- All `/api/admin/*` routes (except `/admin/login`) require the header `x-admin-password: <ADMIN_PASSWORD>` enforced by `artifacts/api-server/src/middlewares/adminAuth.ts`.
- Endpoints (defined in `lib/api-spec/openapi.yaml`): `POST /admin/login`, `GET/POST /admin/links`, `PUT/DELETE /admin/links/{index}`, `POST /admin/links/reset-clicks`, `GET /admin/stats`, `POST /admin/broadcast`.

### Dashboard auth wiring

- `lib/api-client-react/src/custom-fetch.ts` exposes `setExtraHeadersGetter(getter)` (re-exported from `@workspace/api-client-react`). The dashboard registers a getter at module load that pulls `localStorage.admin_password` and attaches `x-admin-password` to every generated hook call. On 401, the dashboard redirects to `/login`.

### Required secrets

- `TELEGRAM_BOT_TOKEN` — the bot token from BotFather.
- `ADMIN_PASSWORD` — shared secret for the admin dashboard.
- `SESSION_SECRET` — reserved for future session-based auth (not used by current admin routes).
