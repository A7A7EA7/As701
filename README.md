# Telegram Loan-Offers Bot

A Telegraf-based Telegram bot for sharing loan-offer links. Fully managed from
inside Telegram — no web dashboard, no database server. Originally built on
Replit; this repo can be cloned and run anywhere with Node.js 24+.

## What's inside

- `artifacts/api-server` — Express server + Telegraf bot (long polling).
  Exposes only `/api/healthz` and `/api/r/:linkId` (click-tracking redirect).
- `lib/db` — Drizzle ORM schema and SQLite (better-sqlite3) client.

## Prerequisites

- Node.js 24+
- pnpm 10+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

> No database server required — the bot uses an embedded SQLite file
> (`./data/bot.db`) created automatically on first run.

## Quick start (local)

```bash
git clone https://github.com/A7A7EA7/As7.git
cd As7
pnpm install

# 1. Copy the env template and set your token
cp .env.example .env
# edit .env: set TELEGRAM_BOT_TOKEN

# 2. Create the database file and tables
pnpm --filter @workspace/db run push

# 3. Run the bot + API server
pnpm --filter @workspace/api-server run dev
```

The bot connects to Telegram immediately via long polling. Open it in Telegram
and send `/start`.

## Required environment variables

See `.env.example` for the full list. The minimum:

| Name                 | Description                                                                      |
| -------------------- | -------------------------------------------------------------------------------- |
| `TELEGRAM_BOT_TOKEN` | Token from @BotFather                                                            |
| `DATABASE_URL`       | Optional. Path to the SQLite file. Defaults to `./data/bot.db` at the repo root. |
| `PORT`               | Optional. Port the API server binds to. Default: `8080`.                         |

## Bot owner

Admin commands and the in-Telegram admin menu are locked to a single Telegram
user ID hard-coded in `artifacts/api-server/src/bot.ts` as `OWNER_ID`
(currently `7900265965`). To make yourself the owner:

1. Message your bot in Telegram and send `/myid` — it replies with your numeric
   Telegram ID.
2. Open `artifacts/api-server/src/bot.ts`, find the `OWNER_ID` constant, and
   replace `7900265965` with your ID.
3. Restart the bot.

## Bot commands

The bot is **locked down to the owner only**. Every incoming message, command,
and button press from anyone whose Telegram ID does not match `OWNER_ID` is
silently ignored — the bot appears unresponsive to non-owners. Outgoing
broadcasts and the click-tracking redirect (`/r/:linkId`) are unaffected.

Owner-only commands:

- `/start`, `/help`, `/myid`, `/restart`, `/contact`
- `/admin`, `/menu` — open the inline admin menu
- `/addlink`, `/removelink`, `/stats`, `/cancel`
- `/backup` — DM yourself a copy of `bot.db`
- `/restore` — reply to a previously sent backup `.db` file with this command
  to overwrite the live database with that backup
- `/autobackup` — show, set, or disable a daily automatic backup
  - `/autobackup 3` schedules a backup every day at 03:00 UTC
  - `/autobackup off` disables it
- `/ban`, `/kick`, `/mute`, `/unmute`, `/warn`, `/warns` — group moderation

### Admin menu

Send `/admin` (or `/menu`) in a private chat with your bot. You'll get an
inline keyboard with buttons for:

- 📊 Stats — totals for starts, link opens, warnings, bans, kicks, mutes
- 📢 Broadcast — send a message to every known user (one-shot or recurring)
- 🔗 Links — add, rename, remove, or reset click counters
- 👥 Users — list known users
- ⚠️ Warnings — view and clear group warnings
- ⚙️ Settings — bot configuration toggles
- ℹ️ Commands — quick reference

You never need to touch the database directly — every action is reachable from
the menu.

## Backing up your data

All bot state lives in a single file: `./data/bot.db`.

- **Easiest**: send `/backup` to your bot in Telegram — it DMs you the current
  database file as a downloadable attachment.
- **Automatic**: send `/autobackup <hour>` (e.g. `/autobackup 3`) and the bot
  will DM you `bot.db` once a day at that UTC hour. `/autobackup off` disables
  it. The bot remembers the last backup date so you'll never get duplicates on
  the same day, even after a restart.
- **Restore from Telegram**: find the backup `.db` file in your chat with the
  bot, reply to it, and send `/restore`. The bot validates the file, swaps
  every table's contents inside one transaction, and reloads its in-memory
  state — no restart needed.
- **Manual**: copy `./data/bot.db` from disk.
- **Reset**: delete the `data/` folder and re-run
  `pnpm --filter @workspace/db run push`.

## Deployment

The repo ships with a production-ready `Dockerfile`, a `render.yaml` blueprint,
and a `fly.toml`, so you can deploy it to almost any host straight from your
GitHub fork. **Always attach a persistent volume for `/data`** — that's where
`bot.db` lives, and without it your bot loses every link, user, and stat on
every redeploy.

### Render (easiest, free tier works)

1. Fork this repo on GitHub.
2. Go to <https://dashboard.render.com/blueprints> → **New Blueprint** → pick
   your fork. Render reads `render.yaml` automatically.
3. When prompted, paste your `TELEGRAM_BOT_TOKEN`. Render provisions a 1 GB
   persistent disk mounted at `/data` and sets `DATABASE_URL=/data/bot.db`.
4. Click **Apply** — first build takes 3–5 minutes. After that, every push to
   your fork auto-deploys.

### Railway

1. Fork the repo, then on Railway: **New Project → Deploy from GitHub Repo**.
   Railway detects the `Dockerfile` automatically.
2. In the service's **Variables** tab, add `TELEGRAM_BOT_TOKEN`.
3. In **Settings → Volumes**, attach a volume mounted at `/data` (1 GB is
   plenty).
4. Deploy.

### Fly.io

```bash
fly launch --no-deploy --copy-config       # uses the bundled fly.toml
fly volumes create bot_data --size 1       # persistent SQLite storage
fly secrets set TELEGRAM_BOT_TOKEN=...     # your token
fly deploy
```

### Any VPS or other Docker host

```bash
docker build -t as7-bot .
docker run -d --name as7-bot \
  --restart unless-stopped \
  -e TELEGRAM_BOT_TOKEN=123:abc \
  -v as7_data:/data \
  -p 8080:8080 \
  as7-bot
```

The bot uses **long polling**, so you do **not** need a public HTTPS URL or a
webhook for it to work. The `/api/r/:linkId` click-tracking redirect *does*
benefit from a public URL, but the bot itself is fully functional on a private
server with only outbound internet access.

### Replit

Already configured via `.replit` — just click **Run** in the Replit workspace
or use **Deployments → Autoscale**.
