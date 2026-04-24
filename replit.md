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
- **Build**: esbuild (CJS bundle)

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server + Telegram bot

## Project: Telegram Loan-Offers Bot

This workspace hosts a Telegraf-based Telegram bot (cloned from https://github.com/A7A7EA7/Telegram-Bot-1.git). The bot is fully managed from inside Telegram via owner-only commands and an inline admin menu — there is no web dashboard. Changes here are NOT auto-pushed to the user's GitHub repo.

### Artifacts

- `artifacts/api-server` (Express + Telegraf bot) — runs the bot via long polling and exposes `/api/healthz` plus `/api/r/:linkId` (click-tracking redirect).
- `artifacts/mockup-sandbox` — design mockup playground (not used by end users).

### Bot specifics (`artifacts/api-server/src/bot.ts`)

- Owner-only commands locked to Telegram ID `7900265965`: `/admin`, `/menu`, `/addlink`, `/removelink`, `/stats`, `/cancel`. Public commands: `/start`, `/help`, `/myid`, `/restart`, `/contact`.
- `/admin` and `/menu` open an inline keyboard menu (Russian labels) for stats, broadcasts, links (add/rename/remove/reset clicks), users, warnings, and settings.
- Inline keyboard on `/start` includes 🔄 Restart and ✉️ Contact buttons. Contact reveals support email `s7s704s7@outlook.com`.
- All persisted state lives in the SQLite file (`./data/bot.db`): links, warnings, stats, known_users, scheduled_broadcasts, recurring_broadcasts, settings.

### Required secrets

- `TELEGRAM_BOT_TOKEN` — the bot token from BotFather.
- `ADMIN_PASSWORD` — kept for parity with the env template; not used by any current code path after the dashboard removal.
- `SESSION_SECRET` — reserved for future session-based auth.
