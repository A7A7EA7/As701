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

- Global lockdown via top-level `bot.use(...)` middleware: every update from a non-`OWNER_ID` user is silently dropped before any handler runs. The bot is effectively private — only the owner sees responses.
- Owner Telegram ID is `OWNER_ID = 7900265965` (constant near the top of `bot.ts`).
- Owner-only commands: `/start`, `/help`, `/myid`, `/restart`, `/contact`, `/admin`, `/menu`, `/addlink`, `/removelink`, `/stats`, `/cancel`, `/backup`, plus group moderation `/ban`, `/kick`, `/mute`, `/unmute`, `/warn`, `/warns`.
- `/admin` and `/menu` open an inline keyboard menu (Russian labels) for stats, broadcasts, links (add/rename/remove/reset clicks), users, warnings, and settings.
- `/backup` calls the shared `sendBackupToOwner(caption)` helper, which runs `wal_checkpoint(TRUNCATE)` then sends the SQLite file via `bot.telegram.sendDocument(OWNER_ID, Input.fromLocalFile(resolveDbPath(), "bot-backup-<iso>.db"))`.
- `/restore` (must reply to a `.db` document, max 50 MB): downloads the file via `ctx.telegram.getFileLink` to a temp dir, opens it read-only with `better-sqlite3` to validate the expected tables (`links`, `stats`, `known_users`, `warnings`, `scheduled_broadcasts`, `settings`, `recurring_broadcasts`), then `ATTACH DATABASE … AS src` on the live `sqliteConnection`, runs `DELETE` + `INSERT … SELECT * FROM src.<table>` inside one transaction for each table, `DETACH`, then calls `clearInMemoryState()` + `loadStateFromDb()` to refresh caches without a process restart.
- `/autobackup` controls a daily auto-backup. Hour (0–23, UTC) is persisted in the `settings` table under key `autoBackupHour`; the date of the last successful auto-backup is persisted under `lastAutoBackupDate` (`YYYY-MM-DD`). `runDueAutoBackup()` is called from the same 30s scheduler tick as broadcasts: when the current UTC hour matches `autoBackupHour` and `lastAutoBackupDate !== today`, it calls `sendBackupToOwner` and updates the marker. An `autoBackupRunning` flag prevents overlap.
- All persisted state lives in the SQLite file (`./data/bot.db`): links, warnings, stats, known_users, scheduled_broadcasts, recurring_broadcasts, settings.

### Deployment from GitHub

The repo includes `Dockerfile`, `.dockerignore`, `render.yaml` (Render Blueprint) and `fly.toml`. Image is multi-stage Node 22 Bookworm slim → builds the api-server bundle → copies the full workspace into the runtime stage so `drizzle-kit push` can apply the schema on first boot. Persistent SQLite file lives under `/data` (set via `ENV DATABASE_URL=/data/bot.db`); every deployment target docs in README mounts a 1 GB volume there. Bot uses long polling so no public URL or webhook is required.

### Required secrets

- `TELEGRAM_BOT_TOKEN` — the bot token from BotFather.
- `ADMIN_PASSWORD` — kept for parity with the env template; not used by any current code path after the dashboard removal.
- `SESSION_SECRET` — reserved for future session-based auth.
