import { Telegraf, Context, Markup, Input } from "telegraf";
import { message } from "telegraf/filters";
import path from "path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { logger } from "./lib/logger";
import { db, linksTable, statsTable, knownUsersTable, warningsTable, scheduledBroadcastsTable, settingsTable, recurringBroadcastsTable, sqliteConnection, resolveDbPath } from "@workspace/db";
import { eq, sql, and, lte, asc } from "drizzle-orm";

const WELCOME_IMAGE = path.join(process.cwd(), "assets", "welcome.png");

const token = process.env["TELEGRAM_BOT_TOKEN"];

if (!token) {
  throw new Error("TELEGRAM_BOT_TOKEN environment variable is required.");
}

const OWNER_ID = 7900265965;
const OWNER_EMAIL = "s7s704s7@outlook.com";

const bot = new Telegraf(token);

interface LinkEntry {
  title: string;
  url: string;
  clicks?: number;
}

const PUBLIC_URL =
  process.env["PUBLIC_URL"] ??
  (process.env["REPLIT_DEV_DOMAIN"]
    ? `https://${process.env["REPLIT_DEV_DOMAIN"]}`
    : "");

const DEFAULT_LINKS: LinkEntry[] = [
  { title: "Joymoney", url: "https://trk.ppdu.ru/click/4M4QBoTB?erid=Kra23k98b" },
  { title: "Webbankir", url: "https://trk.ppdu.ru/click/pyZwQoUH?erid=2SDnjeoAsez" },
  { title: "Быстроденьги", url: "https://trk.ppdu.ru/click/NnmtldWL?erid=2SDnjcrSm9t" },
  { title: "ЛайкЗайм", url: "https://trk.ppdu.ru/click/FsCpBfV5?erid=2SDnjc4SoGv" },
  { title: "Credit7", url: "https://trk.ppdu.ru/click/YW95Dyv0?erid=Kra23w9ze" },
  { title: "Moneyman", url: "https://trk.ppdu.ru/click/EikMKM1w?erid=2SDnjdTrs6M" },
  { title: "МигКредит", url: "https://trk.ppdu.ru/click/ricTCWV1?erid=2SDnjdHgEMQ" },
  { title: "Привет, сосед!", url: "https://trk.ppdu.ru/click/qz6imsqJ?erid=2SDnjeb3GV2" },
  { title: "ДеньгиСразу", url: "https://trk.ppdu.ru/click/r5J4eyjJ?erid=2SDnjeeMK5A" },
  { title: "Турбозайм", url: "https://trk.ppdu.ru/click/CsFAWwg9?erid=2SDnjcvWbxM" },
  { title: "Срочноденьги", url: "https://trk.ppdu.ru/click/qrGZHU0x?erid=2SDnjeVT5Gb" },
  { title: "Belkacredit", url: "https://trk.ppdu.ru/click/rpqpL2EZ?erid=2SDnjeD276A" },
  { title: "До Зарплаты", url: "https://trk.ppdu.ru/click/2Yyc5ZuK?erid=2SDnjevZFtJ" },
  { title: "Мега Деньги", url: "https://trk.ppdu.ru/click/b1cWPsBE?erid=2SDnjbxrnwX" },
  { title: "One Click Money", url: "https://trk.ppdu.ru/click/XcaeZEyu?erid=2SDnjbstvYw" },
];

const linkList: LinkEntry[] = [];

const warnings = new Map<number, Map<number, number>>();

interface BotStats {
  totalStarts: number;
  totalLinkOpens: number;
  totalWarnings: number;
  totalBans: number;
  totalKicks: number;
  totalMutes: number;
}

const stats: BotStats = {
  totalStarts: 0,
  totalLinkOpens: 0,
  totalWarnings: 0,
  totalBans: 0,
  totalKicks: 0,
  totalMutes: 0,
};

const knownUsers = new Set<number>();

function isOwner(ctx: Context): boolean {
  return ctx.from?.id === OWNER_ID;
}

// Global lockdown: only the bot owner can interact with the bot.
// Any update from a non-owner is silently ignored. Outgoing broadcasts and
// the click-tracking redirect are unaffected because they don't go through
// this middleware.
bot.use(async (ctx, next) => {
  if (!ctx.from) return;
  if (ctx.from.id !== OWNER_ID) {
    logger.debug(
      { fromId: ctx.from.id, updateType: ctx.updateType },
      "Ignored update from non-owner",
    );
    return;
  }
  return next();
});

const DEFAULT_WELCOME_CAPTION =
  "👋 *Добро пожаловать!*\n\n" +
  "Выберите подходящее предложение из списка ниже:";

const DEFAULT_BOT_DESCRIPTION =
  "Лучшие предложения займов в одном месте. Нажми кнопку Start, чтобы увидеть актуальный список.";

const settings: {
  welcomeCaption: string;
  botDescription: string;
  autoBackupHour: number | null;
  lastAutoBackupDate: string | null;
} = {
  welcomeCaption: DEFAULT_WELCOME_CAPTION,
  botDescription: DEFAULT_BOT_DESCRIPTION,
  autoBackupHour: null,
  lastAutoBackupDate: null,
};

async function loadSetting(key: string): Promise<string | null> {
  try {
    const rows = await db.select().from(settingsTable).where(eq(settingsTable.key, key));
    return rows[0]?.value ?? null;
  } catch (err) {
    logger.error({ err, key }, "Failed to load setting");
    return null;
  }
}

async function persistSetting(key: string, value: string): Promise<void> {
  try {
    await db
      .insert(settingsTable)
      .values({ key, value })
      .onConflictDoUpdate({ target: settingsTable.key, set: { value } });
  } catch (err) {
    logger.error({ err, key }, "Failed to persist setting");
  }
}

function getWarnings(chatId: number, userId: number): number {
  if (!warnings.has(chatId)) warnings.set(chatId, new Map());
  return warnings.get(chatId)!.get(userId) ?? 0;
}

function addWarning(chatId: number, userId: number): number {
  if (!warnings.has(chatId)) warnings.set(chatId, new Map());
  const count = (warnings.get(chatId)!.get(userId) ?? 0) + 1;
  warnings.get(chatId)!.set(userId, count);
  void persistWarning(chatId, userId, count);
  return count;
}

function resetWarnings(chatId: number, userId: number): void {
  warnings.get(chatId)?.delete(userId);
  void deleteWarningRow(chatId, userId);
}

export function getLinkUrl(index: number): string | null {
  const entry = linkList[index];
  return entry ? entry.url : null;
}

export function recordLinkClick(index: number): void {
  const entry = linkList[index];
  if (!entry) return;
  entry.clicks = (entry.clicks ?? 0) + 1;
  void persistLinkClick(index, entry.clicks);
}

// ===== DB persistence =====

async function loadStateFromDb(): Promise<void> {
  try {
    const linkRows = await db.select().from(linksTable).orderBy(linksTable.position);
    if (linkRows.length === 0) {
      // Seed with defaults on first run
      await db.insert(linksTable).values(
        DEFAULT_LINKS.map((l, i) => ({
          position: i,
          title: l.title,
          url: l.url,
          clicks: 0,
        })),
      );
      linkList.push(...DEFAULT_LINKS.map((l) => ({ ...l, clicks: 0 })));
    } else {
      linkList.length = 0;
      for (const row of linkRows) {
        linkList.push({ title: row.title, url: row.url, clicks: row.clicks });
      }
    }

    const statsRows = await db.select().from(statsTable).where(eq(statsTable.id, 1));
    if (statsRows.length === 0) {
      await db.insert(statsTable).values({ id: 1 });
    } else {
      const row = statsRows[0];
      stats.totalStarts = row.totalStarts;
      stats.totalLinkOpens = row.totalLinkOpens;
      stats.totalWarnings = row.totalWarnings;
      stats.totalBans = row.totalBans;
      stats.totalKicks = row.totalKicks;
      stats.totalMutes = row.totalMutes;
    }

    const userRows = await db.select().from(knownUsersTable);
    for (const row of userRows) {
      knownUsers.add(row.telegramId);
    }

    const warningRows = await db.select().from(warningsTable);
    for (const row of warningRows) {
      if (!warnings.has(row.chatId)) warnings.set(row.chatId, new Map());
      warnings.get(row.chatId)!.set(row.userId, row.count);
    }

    const welcome = await loadSetting("welcomeCaption");
    if (welcome) settings.welcomeCaption = welcome;
    const desc = await loadSetting("botDescription");
    if (desc) settings.botDescription = desc;
    const autoHour = await loadSetting("autoBackupHour");
    if (autoHour !== null) {
      const n = Number(autoHour);
      settings.autoBackupHour = Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
    }
    settings.lastAutoBackupDate = await loadSetting("lastAutoBackupDate");

    logger.info(
      { links: linkList.length, users: knownUsers.size },
      "Loaded persisted bot state from database",
    );
  } catch (err) {
    logger.error({ err }, "Failed to load bot state from database");
  }
}

async function persistStats(): Promise<void> {
  try {
    await db
      .insert(statsTable)
      .values({ id: 1, ...stats })
      .onConflictDoUpdate({ target: statsTable.id, set: stats });
  } catch (err) {
    logger.error({ err }, "Failed to persist stats");
  }
}

async function persistKnownUser(userId: number): Promise<void> {
  try {
    await db
      .insert(knownUsersTable)
      .values({ telegramId: userId })
      .onConflictDoNothing();
  } catch (err) {
    logger.error({ err, userId }, "Failed to persist known user");
  }
}

async function persistWarning(chatId: number, userId: number, count: number): Promise<void> {
  try {
    await db
      .insert(warningsTable)
      .values({ chatId, userId, count })
      .onConflictDoUpdate({
        target: [warningsTable.chatId, warningsTable.userId],
        set: { count },
      });
  } catch (err) {
    logger.error({ err, chatId, userId }, "Failed to persist warning");
  }
}

async function deleteWarningRow(chatId: number, userId: number): Promise<void> {
  try {
    await db
      .delete(warningsTable)
      .where(sql`${warningsTable.chatId} = ${chatId} AND ${warningsTable.userId} = ${userId}`);
  } catch (err) {
    logger.error({ err, chatId, userId }, "Failed to delete warning");
  }
}

async function persistLinkClick(position: number, clicks: number): Promise<void> {
  try {
    await db.update(linksTable).set({ clicks }).where(eq(linksTable.position, position));
  } catch (err) {
    logger.error({ err, position }, "Failed to persist link click");
  }
}

async function rewriteAllLinks(): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(linksTable);
      if (linkList.length > 0) {
        await tx.insert(linksTable).values(
          linkList.map((l, i) => ({
            position: i,
            title: l.title,
            url: l.url,
            clicks: l.clicks ?? 0,
          })),
        );
      }
    });
  } catch (err) {
    logger.error({ err }, "Failed to rewrite links");
  }
}

// ===== Bot logic =====

async function isAdmin(ctx: Context, userId: number): Promise<boolean> {
  if (!ctx.chat) return false;
  try {
    const member = await ctx.telegram.getChatMember(ctx.chat.id, userId);
    return ["administrator", "creator"].includes(member.status);
  } catch {
    return false;
  }
}

function buildLinkButtons() {
  return linkList.map((entry, i) => {
    const url = PUBLIC_URL ? `${PUBLIC_URL}/api/r/${i}` : entry.url;
    return [Markup.button.url(`${i + 1}. ${entry.title}`, url)];
  });
}

function buildStartKeyboard() {
  const buttons = buildLinkButtons();
  buttons.push([
    Markup.button.callback("🔄 Рестарт", "restart"),
    Markup.button.callback("✉️ Контакты", "contact"),
  ]);
  return Markup.inlineKeyboard(buttons);
}

async function getTargetUser(ctx: Context): Promise<{ id: number; name: string } | null> {
  const msg = ctx.message;
  if (!msg || !("reply_to_message" in msg) || !msg.reply_to_message) return null;
  const target = msg.reply_to_message.from;
  if (!target) return null;
  return {
    id: target.id,
    name: target.first_name + (target.last_name ? ` ${target.last_name}` : ""),
  };
}

async function sendStartScreen(ctx: Context): Promise<void> {
  const keyboard = buildStartKeyboard();
  await ctx.replyWithPhoto(Input.fromLocalFile(WELCOME_IMAGE), {
    caption: settings.welcomeCaption,
    parse_mode: "Markdown",
    ...keyboard,
  });
}

bot.command("start", async (ctx) => {
  stats.totalStarts += 1;
  void persistStats();
  if (ctx.from?.id) {
    knownUsers.add(ctx.from.id);
    void persistKnownUser(ctx.from.id);
  }
  await sendStartScreen(ctx);
});

bot.action("restart", async (ctx) => {
  try {
    await ctx.answerCbQuery("Рестарт…");
  } catch {
    // ignore
  }
  stats.totalStarts += 1;
  void persistStats();
  if (ctx.from?.id) {
    knownUsers.add(ctx.from.id);
    void persistKnownUser(ctx.from.id);
  }
  await sendStartScreen(ctx);
});

bot.action("contact", async (ctx) => {
  try {
    await ctx.answerCbQuery();
  } catch {
    // ignore
  }
  await ctx.reply(
    "✉️ *Контакты*\n\n" +
      `Напишите мне на: \`${OWNER_EMAIL}\`\n\n` +
      "_Нажмите на адрес, чтобы скопировать его._",
    { parse_mode: "Markdown" },
  );
});

bot.command("myid", (ctx) => {
  const id = ctx.from?.id;
  if (!id) return;
  ctx.reply(`🆔 Your Telegram user ID is: \`${id}\``, { parse_mode: "Markdown" });
});

bot.command("help", (ctx) => {
  if (isOwner(ctx)) {
    ctx.reply(
      "*📋 Owner Commands*\n\n" +
        "🔗 *General*:\n" +
        "/start — Show the welcome screen and offers\n" +
        "/links — Show the link list\n" +
        "/help — Show this help message\n" +
        "/myid — Show your Telegram user ID\n\n" +
        "👮 *Moderation* (reply to a user's message):\n" +
        "/ban — Permanently ban a user\n" +
        "/kick — Remove a user (they can rejoin)\n" +
        "/mute — Restrict a user from sending messages\n" +
        "/unmute — Restore a user's messaging rights\n" +
        "/warn — Issue a warning (auto-ban at 3 warnings)\n" +
        "/warns — Check a user's warning count\n\n" +
        "🔒 *Owner only*:\n" +
        "/addlink `<title> | <url>` — Add a link to the list\n" +
        "/removelink `<number>` — Remove a link by number\n" +
        "/stats — Show bot statistics\n\n" +
        `✉️ *Contact*: ${OWNER_EMAIL}`,
      { parse_mode: "Markdown" },
    );
    return;
  }
  ctx.reply(
    "*📋 Available Commands*\n\n" +
      "/start — Показать приветствие и список предложений\n" +
      "/links — Показать список ссылок\n" +
      "/help — Показать это сообщение\n" +
      "/myid — Показать ваш Telegram ID\n\n" +
      `✉️ *Контакты*: ${OWNER_EMAIL}`,
    { parse_mode: "Markdown" },
  );
});

bot.command("links", (ctx) => {
  stats.totalLinkOpens += 1;
  void persistStats();
  if (ctx.from?.id) {
    knownUsers.add(ctx.from.id);
    void persistKnownUser(ctx.from.id);
  }

  if (linkList.length === 0) {
    return ctx.reply("📭 No links yet. The owner can add links from the dashboard.");
  }

  const keyboard = buildStartKeyboard();

  ctx.reply(
    "🔗 *Список предложений*\n\nНажмите на любую кнопку, чтобы открыть ссылку:",
    {
      parse_mode: "Markdown",
      ...keyboard,
    },
  );
});

bot.command("addlink", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ Only the bot owner can add links. Use the admin dashboard.");
  }

  const text = ctx.message && "text" in ctx.message ? ctx.message.text : "";
  const parts = text.replace(/^\/addlink\s*/, "").split("|");

  if (parts.length < 2) {
    return ctx.reply(
      "⚠️ Usage: `/addlink Title | https://yourlink.com`",
      { parse_mode: "Markdown" },
    );
  }

  const title = parts[0].trim();
  const url = parts[1].trim();

  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    return ctx.reply("⚠️ Please provide a valid URL starting with http:// or https://");
  }

  linkList.push({ title, url, clicks: 0 });
  await rewriteAllLinks();
  logger.info({ adminId: ctx.from?.id, title, url }, "Link added");

  ctx.reply(
    `✅ Link added as #${linkList.length}:\n*${title}*`,
    { parse_mode: "Markdown" },
  );
});

bot.command("removelink", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ Only the bot owner can remove links. Use the admin dashboard.");
  }

  const text = ctx.message && "text" in ctx.message ? ctx.message.text : "";
  const numStr = text.replace(/^\/removelink\s*/, "").trim();
  const num = parseInt(numStr, 10);

  if (isNaN(num) || num < 1 || num > linkList.length) {
    return ctx.reply(
      `⚠️ Please specify a valid link number between 1 and ${linkList.length}.\nUsage: \`/removelink 1\``,
      { parse_mode: "Markdown" },
    );
  }

  const removed = linkList.splice(num - 1, 1)[0];
  await rewriteAllLinks();
  logger.info({ adminId: ctx.from?.id, removed }, "Link removed");

  ctx.reply(`🗑 Removed link #${num}: *${removed.title}*`, { parse_mode: "Markdown" });
});

bot.on(message("new_chat_members"), async (ctx) => {
  for (const member of ctx.message.new_chat_members) {
    const name = member.first_name + (member.last_name ? ` ${member.last_name}` : "");
    const chatTitle = ctx.chat.title ?? "this group";
    await ctx.replyWithPhoto(Input.fromLocalFile(WELCOME_IMAGE), {
      caption:
        `👋 Welcome to *${chatTitle}*, *${name}*!\n\n` +
        "Please read the group rules and be respectful to everyone. We're glad you're here! 🎉",
      parse_mode: "Markdown",
    });
    logger.info({ userId: member.id, chat: ctx.chat.id }, "New member welcomed");
  }
});

bot.on(message("left_chat_member"), async (ctx) => {
  const member = ctx.message.left_chat_member;
  const name = member.first_name + (member.last_name ? ` ${member.last_name}` : "");
  await ctx.reply(`👋 *${name}* has left the group. Goodbye!`, { parse_mode: "Markdown" });
});

bot.command("ban", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to ban them.");
  }

  if (await isAdmin(ctx, target.id)) {
    return ctx.reply("⚠️ You cannot ban another admin.");
  }

  try {
    await ctx.telegram.banChatMember(ctx.chat!.id, target.id);
    resetWarnings(ctx.chat!.id, target.id);
    stats.totalBans += 1;
    void persistStats();
    await ctx.reply(`🔨 *${target.name}* has been banned.`, { parse_mode: "Markdown" });
    logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: ctx.chat!.id }, "User banned");
  } catch (err) {
    logger.error({ err }, "Failed to ban user");
    ctx.reply("❌ Failed to ban the user. Make sure I have admin rights.");
  }
});

bot.command("kick", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to kick them.");
  }

  if (await isAdmin(ctx, target.id)) {
    return ctx.reply("⚠️ You cannot kick another admin.");
  }

  try {
    await ctx.telegram.banChatMember(ctx.chat!.id, target.id);
    await ctx.telegram.unbanChatMember(ctx.chat!.id, target.id);
    stats.totalKicks += 1;
    void persistStats();
    await ctx.reply(`👢 *${target.name}* has been kicked. They can rejoin with an invite link.`, { parse_mode: "Markdown" });
    logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: ctx.chat!.id }, "User kicked");
  } catch (err) {
    logger.error({ err }, "Failed to kick user");
    ctx.reply("❌ Failed to kick the user. Make sure I have admin rights.");
  }
});

bot.command("mute", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to mute them.");
  }

  if (await isAdmin(ctx, target.id)) {
    return ctx.reply("⚠️ You cannot mute another admin.");
  }

  try {
    await ctx.telegram.restrictChatMember(ctx.chat!.id, target.id, {
      permissions: {
        can_send_messages: false,
        can_send_audios: false,
        can_send_documents: false,
        can_send_photos: false,
        can_send_videos: false,
        can_send_video_notes: false,
        can_send_voice_notes: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
        can_change_info: false,
        can_invite_users: false,
        can_pin_messages: false,
      },
    });
    stats.totalMutes += 1;
    void persistStats();
    await ctx.reply(`🔇 *${target.name}* has been muted.`, { parse_mode: "Markdown" });
    logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: ctx.chat!.id }, "User muted");
  } catch (err) {
    logger.error({ err }, "Failed to mute user");
    ctx.reply("❌ Failed to mute the user. Make sure I have admin rights.");
  }
});

bot.command("unmute", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to unmute them.");
  }

  try {
    await ctx.telegram.restrictChatMember(ctx.chat!.id, target.id, {
      permissions: {
        can_send_messages: true,
        can_send_audios: true,
        can_send_documents: true,
        can_send_photos: true,
        can_send_videos: true,
        can_send_video_notes: true,
        can_send_voice_notes: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
        can_change_info: false,
        can_invite_users: true,
        can_pin_messages: false,
      },
    });
    await ctx.reply(`🔊 *${target.name}* has been unmuted.`, { parse_mode: "Markdown" });
    logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: ctx.chat!.id }, "User unmuted");
  } catch (err) {
    logger.error({ err }, "Failed to unmute user");
    ctx.reply("❌ Failed to unmute the user. Make sure I have admin rights.");
  }
});

bot.command("warn", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to warn them.");
  }

  if (await isAdmin(ctx, target.id)) {
    return ctx.reply("⚠️ You cannot warn another admin.");
  }

  const chatId = ctx.chat!.id;
  const count = addWarning(chatId, target.id);
  stats.totalWarnings += 1;
  void persistStats();
  const maxWarnings = 3;

  if (count >= maxWarnings) {
    try {
      await ctx.telegram.banChatMember(chatId, target.id);
      resetWarnings(chatId, target.id);
      stats.totalBans += 1;
      void persistStats();
      await ctx.reply(
        `🚫 *${target.name}* has reached ${maxWarnings} warnings and has been *automatically banned*.`,
        { parse_mode: "Markdown" },
      );
      logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: chatId }, "User auto-banned after max warnings");
    } catch (err) {
      logger.error({ err }, "Failed to auto-ban user");
      ctx.reply("❌ Failed to ban the user after max warnings. Make sure I have admin rights.");
    }
  } else {
    await ctx.reply(
      `⚠️ *${target.name}* has been warned. (${count}/${maxWarnings} warnings)\n\n` +
        `At ${maxWarnings} warnings they will be automatically banned.`,
      { parse_mode: "Markdown" },
    );
    logger.info({ targetId: target.id, ownerId: ctx.from?.id, chat: chatId, count }, "User warned");
  }
});

bot.command("stats", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ Only the bot owner can view stats. Use the admin dashboard.");
  }

  let activeWarnings = 0;
  let usersWithWarnings = 0;
  for (const perChat of warnings.values()) {
    for (const count of perChat.values()) {
      activeWarnings += count;
      if (count > 0) usersWithWarnings += 1;
    }
  }

  const totalClicks = linkList.reduce((sum, e) => sum + (e.clicks ?? 0), 0);
  const ranked = linkList
    .map((e, i) => ({ i, title: e.title, clicks: e.clicks ?? 0 }))
    .sort((a, b) => b.clicks - a.clicks);

  const top =
    ranked
      .slice(0, 10)
      .map((e) => `  ${e.i + 1}. ${e.title} — *${e.clicks}*`)
      .join("\n") || "  _no clicks yet_";

  ctx.reply(
    "📊 *Bot Statistics*\n\n" +
      `👥 Unique users: *${knownUsers.size}*\n` +
      `▶️ Total /start invocations: *${stats.totalStarts}*\n` +
      `🔗 Total /links opens: *${stats.totalLinkOpens}*\n` +
      `🧾 Loan offers in list: *${linkList.length}*\n` +
      `🖱 Total offer clicks: *${totalClicks}*\n\n` +
      "*Top offers (clicks):*\n" +
      top +
      "\n\n" +
      "*Moderation (cumulative):*\n" +
      `⚠️ Warnings issued: *${stats.totalWarnings}*\n` +
      `🔨 Bans: *${stats.totalBans}*\n` +
      `👢 Kicks: *${stats.totalKicks}*\n` +
      `🔇 Mutes: *${stats.totalMutes}*\n\n` +
      "*Currently active warnings:*\n" +
      `📋 Total points: *${activeWarnings}*\n` +
      `👤 Users with warnings: *${usersWithWarnings}*`,
    { parse_mode: "Markdown" },
  );
});

bot.command("warns", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ This command is restricted to the bot owner.");
  }

  const target = await getTargetUser(ctx);
  if (!target) {
    return ctx.reply("↩️ Reply to a user's message to check their warnings.");
  }

  const count = getWarnings(ctx.chat!.id, target.id);
  ctx.reply(`📋 *${target.name}* has *${count}/3* warnings.`, { parse_mode: "Markdown" });
});

// ===== In-bot Admin Menu =====

type OwnerInteraction =
  | { mode: "idle" }
  | { mode: "addlink" }
  | { mode: "broadcast" }
  | { mode: "schedule_time" }
  | { mode: "schedule_message"; scheduledAt: Date }
  | { mode: "rename_link"; index: number }
  | { mode: "edit_welcome" }
  | { mode: "edit_description" }
  | { mode: "recurring_time"; kind: "daily" | "weekly"; dayOfWeek?: number }
  | {
      mode: "recurring_message";
      kind: "daily" | "weekly";
      hour: number;
      minute: number;
      dayOfWeek?: number;
    };

const ownerInteractions = new Map<number, OwnerInteraction>();

function getOwnerMode(userId: number): OwnerInteraction {
  return ownerInteractions.get(userId) ?? { mode: "idle" };
}

function setOwnerMode(userId: number, state: OwnerInteraction): void {
  ownerInteractions.set(userId, state);
}

function buildAdminMainMenu() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback("📊 Статистика", "admin:stats"),
      Markup.button.callback("📢 Рассылка", "admin:broadcast"),
    ],
    [
      Markup.button.callback("🔗 Ссылки", "admin:links"),
      Markup.button.callback("👥 Пользователи", "admin:users"),
    ],
    [
      Markup.button.callback("⚠️ Предупреждения", "admin:warnings"),
      Markup.button.callback("⚙️ Настройки", "admin:settings"),
    ],
    [
      Markup.button.callback("ℹ️ Команды", "admin:help"),
      Markup.button.callback("❌ Закрыть", "admin:close"),
    ],
  ]);
}

const ADMIN_MAIN_TEXT =
  "⚙️ *Админ-меню*\n\nВыберите действие:";

async function showAdminMain(ctx: Context, edit: boolean): Promise<void> {
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  const opts = { parse_mode: "Markdown" as const, ...buildAdminMainMenu() };
  if (edit) {
    try {
      await ctx.editMessageText(ADMIN_MAIN_TEXT, opts);
      return;
    } catch {
      // fall through to reply if editing failed
    }
  }
  await ctx.reply(ADMIN_MAIN_TEXT, opts);
}

bot.command("admin", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ Меню доступно только владельцу.");
  }
  await showAdminMain(ctx, false);
});

bot.command("menu", async (ctx) => {
  if (!isOwner(ctx)) {
    return ctx.reply("⛔ Меню доступно только владельцу.");
  }
  await showAdminMain(ctx, false);
});

bot.command("cancel", async (ctx) => {
  if (!isOwner(ctx)) return;
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  await ctx.reply("✅ Действие отменено.");
});

async function sendBackupToOwner(caption: string): Promise<void> {
  // Flush WAL into the main database file so the backup is consistent.
  sqliteConnection.pragma("wal_checkpoint(TRUNCATE)");
  const dbPath = resolveDbPath();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await bot.telegram.sendDocument(
    OWNER_ID,
    Input.fromLocalFile(dbPath, `bot-backup-${stamp}.db`),
    { caption },
  );
  logger.info({ dbPath }, "Sent database backup to owner");
}

bot.command("backup", async (ctx) => {
  if (!isOwner(ctx)) return;
  try {
    await sendBackupToOwner("💾 Резервная копия базы данных");
  } catch (err) {
    logger.error({ err }, "Failed to send database backup");
    await ctx.reply("❌ Не удалось создать резервную копию базы данных.");
  }
});

bot.command("autobackup", async (ctx) => {
  if (!isOwner(ctx)) return;
  const arg = ctx.message.text.split(/\s+/)[1]?.toLowerCase();

  if (!arg) {
    const status =
      settings.autoBackupHour === null
        ? "🔕 Авто-резервирование выключено."
        : `🟢 Авто-резервирование включено: каждый день в ${String(settings.autoBackupHour).padStart(2, "0")}:00 UTC.`;
    await ctx.reply(
      `${status}\n\n` +
        `Использование:\n` +
        `• /autobackup <0-23> — установить час (UTC)\n` +
        `• /autobackup off — отключить`,
    );
    return;
  }

  if (arg === "off" || arg === "disable" || arg === "выкл") {
    settings.autoBackupHour = null;
    await persistSetting("autoBackupHour", "");
    await ctx.reply("🔕 Авто-резервирование отключено.");
    return;
  }

  const hour = Number(arg);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    await ctx.reply("⚠️ Укажите час от 0 до 23, либо `off`.");
    return;
  }
  settings.autoBackupHour = hour;
  // Reset the "already sent today" marker so today's run can fire if its hour hasn't passed yet.
  settings.lastAutoBackupDate = null;
  await persistSetting("autoBackupHour", String(hour));
  await persistSetting("lastAutoBackupDate", "");
  await ctx.reply(
    `🟢 Авто-резервирование включено: каждый день в ${String(hour).padStart(2, "0")}:00 UTC.`,
  );
});

let autoBackupRunning = false;

async function runDueAutoBackup(): Promise<void> {
  if (autoBackupRunning) return;
  if (settings.autoBackupHour === null) return;
  const now = new Date();
  if (now.getUTCHours() !== settings.autoBackupHour) return;
  const today = now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  if (settings.lastAutoBackupDate === today) return;

  autoBackupRunning = true;
  try {
    await sendBackupToOwner(`💾 Авто-резервная копия (${today} UTC)`);
    settings.lastAutoBackupDate = today;
    await persistSetting("lastAutoBackupDate", today);
  } catch (err) {
    logger.error({ err }, "Auto-backup failed");
  } finally {
    autoBackupRunning = false;
  }
}

const RESTORE_TABLES = [
  "links",
  "stats",
  "known_users",
  "warnings",
  "scheduled_broadcasts",
  "settings",
  "recurring_broadcasts",
] as const;

const MAX_RESTORE_BYTES = 50 * 1024 * 1024; // 50 MB

function clearInMemoryState(): void {
  linkList.length = 0;
  knownUsers.clear();
  warnings.clear();
  stats.totalStarts = 0;
  stats.totalLinkOpens = 0;
  stats.totalWarnings = 0;
  stats.totalBans = 0;
  stats.totalKicks = 0;
  stats.totalMutes = 0;
  settings.welcomeCaption = DEFAULT_WELCOME_CAPTION;
  settings.botDescription = DEFAULT_BOT_DESCRIPTION;
  settings.autoBackupHour = null;
  settings.lastAutoBackupDate = null;
}

bot.command("restore", async (ctx) => {
  if (!isOwner(ctx)) return;

  const replied = ctx.message?.reply_to_message;
  const doc =
    replied && "document" in replied ? replied.document : undefined;
  if (!doc) {
    await ctx.reply(
      "⚠️ Чтобы восстановить базу, ответьте командой /restore на сообщение с файлом резервной копии (.db).",
    );
    return;
  }
  if (!doc.file_name?.toLowerCase().endsWith(".db")) {
    await ctx.reply("⚠️ Файл должен иметь расширение .db");
    return;
  }
  if (doc.file_size && doc.file_size > MAX_RESTORE_BYTES) {
    await ctx.reply(
      `⚠️ Файл слишком большой (>${Math.round(MAX_RESTORE_BYTES / 1024 / 1024)} МБ).`,
    );
    return;
  }

  const tmpDir = mkdtempSync(path.join(tmpdir(), "bot-restore-"));
  const tmpPath = path.join(tmpDir, "restore.db");

  try {
    await ctx.reply("⏳ Скачиваю резервную копию…");

    const link = await ctx.telegram.getFileLink(doc.file_id);
    const res = await fetch(link.toString());
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(tmpPath, buf);

    // Validate the file is a real SQLite DB with the expected tables.
    const probe = new Database(tmpPath, { readonly: true });
    try {
      const tables = probe
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${RESTORE_TABLES.map(() => "?").join(",")})`,
        )
        .all(...RESTORE_TABLES)
        .map((r) => (r as { name: string }).name);
      const missing = RESTORE_TABLES.filter((t) => !tables.includes(t));
      if (missing.length) {
        throw new Error(`missing tables: ${missing.join(", ")}`);
      }
    } finally {
      probe.close();
    }

    await ctx.reply("⏳ Применяю резервную копию…");

    // Atomically swap data: ATTACH the uploaded file, replace every table's
    // contents inside one transaction, DETACH. The live connection stays open.
    sqliteConnection.exec(`ATTACH DATABASE '${tmpPath.replace(/'/g, "''")}' AS src`);
    try {
      const swap = sqliteConnection.transaction(() => {
        for (const t of RESTORE_TABLES) {
          sqliteConnection.exec(`DELETE FROM "${t}"`);
          sqliteConnection.exec(`INSERT INTO "${t}" SELECT * FROM src."${t}"`);
        }
      });
      swap();
    } finally {
      sqliteConnection.exec("DETACH DATABASE src");
    }

    // Refresh in-memory caches from the newly restored data.
    clearInMemoryState();
    await loadStateFromDb();

    await ctx.reply(
      `✅ База восстановлена.\n\n` +
        `🔗 Ссылок: ${linkList.length}\n` +
        `👥 Известных пользователей: ${knownUsers.size}\n` +
        `📊 Запусков: ${stats.totalStarts}`,
    );
    logger.info(
      {
        links: linkList.length,
        users: knownUsers.size,
        sourceFile: doc.file_name,
      },
      "Database restored from backup",
    );
  } catch (err) {
    logger.error({ err }, "Failed to restore database");
    await ctx.reply(
      `❌ Не удалось восстановить базу: ${err instanceof Error ? err.message : "неизвестная ошибка"}`,
    );
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
});

async function ownerGate(ctx: Context): Promise<boolean> {
  if (!isOwner(ctx)) {
    try {
      await ctx.answerCbQuery("⛔ Только для владельца");
    } catch {
      // ignore
    }
    return false;
  }
  return true;
}

bot.action("admin:main", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await showAdminMain(ctx, true);
});

bot.action("admin:close", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery("Закрыто"); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  try { await ctx.deleteMessage(); } catch { /* ignore */ }
});

bot.action("admin:stats", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const s = adminGetStats();
  const top = s.topOffers.length
    ? s.topOffers.map((o) => `  ${o.index + 1}. ${o.title} — *${o.clicks}*`).join("\n")
    : "  _нет кликов_";
  const text =
    "📊 *Статистика*\n\n" +
    `👥 Уникальных пользователей: *${s.uniqueUsers}*\n` +
    `▶️ Всего /start: *${s.totalStarts}*\n` +
    `🔗 Всего /links: *${s.totalLinkOpens}*\n` +
    `🧾 Предложений в списке: *${s.totalLinks}*\n` +
    `🖱 Всего кликов: *${s.totalClicks}*\n\n` +
    "*Топ предложений:*\n" + top + "\n\n" +
    "*Модерация (всего):*\n" +
    `⚠️ Предупреждений: *${s.totalWarnings}*\n` +
    `🔨 Банов: *${s.totalBans}*\n` +
    `👢 Киков: *${s.totalKicks}*\n` +
    `🔇 Мутов: *${s.totalMutes}*\n\n` +
    "*Активные предупреждения:*\n" +
    `📋 Сумма очков: *${s.activeWarningPoints}*\n` +
    `👤 Пользователей: *${s.usersWithWarnings}*`;
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:main")]]),
  });
});

async function showLinksMenu(ctx: Context): Promise<void> {
  const links = listLinks();
  const list = links.length
    ? links.map((l) => `${l.index + 1}. *${l.title}* — ${l.clicks} кликов`).join("\n")
    : "_Список пуст_";
  const text = `🔗 *Управление ссылками*\n\n${list}\n\nВыберите действие:`;
  const buttons = [
    [
      Markup.button.callback("➕ Добавить", "admin:links:add"),
      Markup.button.callback("✏️ Переименовать", "admin:links:rename"),
    ],
    [
      Markup.button.callback("➖ Удалить", "admin:links:remove"),
      Markup.button.callback("🔄 Сбросить клики", "admin:links:reset"),
    ],
    [Markup.button.callback("🔙 Назад", "admin:main")],
  ];
  await ctx.editMessageText(text, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard(buttons),
  });
}

bot.action("admin:links", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  await showLinksMenu(ctx);
});

bot.action("admin:links:add", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "addlink" });
  await ctx.editMessageText(
    "➕ *Добавить ссылку*\n\nОтправьте новую ссылку в формате:\n`Название | https://example.com`\n\nИли нажмите Отмена / отправьте /cancel.",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:links")]]),
    },
  );
});

bot.action("admin:links:remove", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const links = listLinks();
  if (links.length === 0) {
    await ctx.editMessageText("📭 Удалять нечего.", {
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:links")]]),
    });
    return;
  }
  const buttons = links.map((l) => [
    Markup.button.callback(`${l.index + 1}. ${l.title}`, `admin:links:remove:${l.index}`),
  ]);
  buttons.push([Markup.button.callback("🔙 Назад", "admin:links")]);
  await ctx.editMessageText("➖ *Нажмите на ссылку, чтобы удалить её*", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard(buttons),
  });
});

bot.action(/^admin:links:remove:(\d+)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const index = parseInt(m[1], 10);
  try { await ctx.answerCbQuery("Удаляю..."); } catch { /* ignore */ }
  const removed = await adminRemoveLink(index);
  if (!removed) {
    await ctx.editMessageText("❌ Ссылка не найдена.", {
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:links")]]),
    });
    return;
  }
  await showLinksMenu(ctx);
  await ctx.reply(`🗑 Удалена: *${removed.title}*`, { parse_mode: "Markdown" });
});

bot.action("admin:links:reset", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText("⚠️ Сбросить *все* счётчики кликов до нуля?", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [
        Markup.button.callback("✅ Да, сбросить", "admin:links:reset:yes"),
        Markup.button.callback("❌ Отмена", "admin:links"),
      ],
    ]),
  });
});

bot.action("admin:links:reset:yes", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery("Сбрасываю..."); } catch { /* ignore */ }
  await adminResetClicks();
  await showLinksMenu(ctx);
  await ctx.reply("✅ Все счётчики кликов сброшены.");
});

bot.action("admin:links:rename", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const links = listLinks();
  if (links.length === 0) {
    await ctx.editMessageText("📭 Переименовывать нечего.", {
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:links")]]),
    });
    return;
  }
  const buttons = links.map((l) => [
    Markup.button.callback(`${l.index + 1}. ${l.title}`, `admin:links:rename:${l.index}`),
  ]);
  buttons.push([Markup.button.callback("🔙 Назад", "admin:links")]);
  await ctx.editMessageText("✏️ *Выберите ссылку для переименования*", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard(buttons),
  });
});

bot.action(/^admin:links:rename:(\d+)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const index = parseInt(m[1], 10);
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const link = listLinks()[index];
  if (!link) {
    await ctx.editMessageText("❌ Ссылка не найдена.", {
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:links")]]),
    });
    return;
  }
  setOwnerMode(ctx.from!.id, { mode: "rename_link", index });
  await ctx.editMessageText(
    `✏️ *Переименовать ссылку #${index + 1}*\n\nТекущее название: *${link.title}*\n\nОтправьте новое название или /cancel.`,
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:links")]]),
    },
  );
});

async function showSettingsMenu(ctx: Context, edit: boolean): Promise<void> {
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  const text =
    "⚙️ *Настройки бота*\n\n" +
    "*Приветствие (после Start):*\n" +
    `_${truncate(settings.welcomeCaption, 200)}_\n\n` +
    "*Описание (до Start):*\n" +
    `_${truncate(settings.botDescription, 200)}_\n\n` +
    "Выберите, что изменить:";
  const opts = {
    parse_mode: "Markdown" as const,
    ...Markup.inlineKeyboard([
      [Markup.button.callback("👋 Приветствие", "admin:settings:welcome")],
      [Markup.button.callback("📝 Описание бота", "admin:settings:description")],
      [
        Markup.button.callback("♻️ Сбросить", "admin:settings:reset"),
        Markup.button.callback("🔙 Назад", "admin:main"),
      ],
    ]),
  };
  if (edit) {
    try {
      await ctx.editMessageText(text, opts);
      return;
    } catch {
      // fall through
    }
  }
  await ctx.reply(text, opts);
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + "…" : s;
}

bot.action("admin:settings", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await showSettingsMenu(ctx, true);
});

bot.action("admin:settings:welcome", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "edit_welcome" });
  await ctx.editMessageText(
    "👋 *Изменить приветствие*\n\n" +
      "Это сообщение показывается под картинкой после нажатия Start.\n\n" +
      "*Текущее:*\n" +
      `${settings.welcomeCaption}\n\n` +
      "Отправьте новый текст (Markdown поддерживается) или /cancel.",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:settings")]]),
    },
  );
});

bot.action("admin:settings:description", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "edit_description" });
  await ctx.editMessageText(
    "📝 *Изменить описание бота*\n\n" +
      "Это текст, который Telegram показывает в пустом чате с ботом — *до* того, как пользователь нажал Start.\n\n" +
      "*Текущее:*\n" +
      `${settings.botDescription}\n\n` +
      "Отправьте новый текст (до 512 символов, без Markdown) или /cancel.\n\n" +
      "_Изменение применится в Telegram через несколько минут._",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:settings")]]),
    },
  );
});

bot.action("admin:settings:reset", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText("♻️ Сбросить *оба* текста к значениям по умолчанию?", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [
        Markup.button.callback("✅ Да", "admin:settings:reset:yes"),
        Markup.button.callback("❌ Отмена", "admin:settings"),
      ],
    ]),
  });
});

bot.action("admin:settings:reset:yes", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery("Сбрасываю..."); } catch { /* ignore */ }
  settings.welcomeCaption = DEFAULT_WELCOME_CAPTION;
  settings.botDescription = DEFAULT_BOT_DESCRIPTION;
  await persistSetting("welcomeCaption", DEFAULT_WELCOME_CAPTION);
  await persistSetting("botDescription", DEFAULT_BOT_DESCRIPTION);
  try { await bot.telegram.setMyDescription(DEFAULT_BOT_DESCRIPTION); } catch (err) {
    logger.warn({ err }, "Failed to apply default description in Telegram");
  }
  await showSettingsMenu(ctx, true);
  await ctx.reply("✅ Тексты сброшены к значениям по умолчанию.");
});

bot.action("admin:broadcast", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  const pending = await listPendingBroadcasts();
  const recurring = await listRecurringBroadcasts();
  const activeRec = recurring.filter((r) => r.active).length;
  await ctx.editMessageText(
    "📢 *Рассылка*\n\n" +
      `👥 Получателей: *${knownUsers.size}*\n` +
      `📅 Запланировано: *${pending.length}*\n` +
      `🔁 Повторяющихся (активных): *${activeRec}*\n\nВыберите действие:`,
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([
        [Markup.button.callback("⚡ Отправить сейчас", "admin:broadcast:now")],
        [
          Markup.button.callback("📅 Запланировать", "admin:broadcast:schedule"),
          Markup.button.callback("🔁 Повторяющиеся", "admin:broadcast:recurring"),
        ],
        [
          Markup.button.callback("📋 Список", "admin:broadcast:list"),
          Markup.button.callback("🔙 Назад", "admin:main"),
        ],
      ]),
    },
  );
});

bot.action("admin:broadcast:now", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "broadcast" });
  await ctx.editMessageText(
    `⚡ *Отправить сейчас*\n\nОтправьте текст сообщения для немедленной рассылки (поддерживается Markdown).\n\nПолучателей: *${knownUsers.size}*\n\nИли нажмите Отмена / отправьте /cancel.`,
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast")]]),
    },
  );
});

bot.action("admin:broadcast:schedule", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "schedule_time" });
  await ctx.editMessageText(
    "📅 *Запланировать рассылку*\n\n" +
      "Когда отправить? Поддерживаемые форматы (московское время):\n" +
      "• `30` — через 30 минут\n" +
      "• `2ч` или `2h` — через 2 часа\n" +
      "• `1д` или `1d` — через 1 день\n" +
      "• `15:30` — сегодня в 15:30 (или завтра, если время уже прошло)\n" +
      "• `25.04.2026 15:30` — конкретная дата и время\n\n" +
      "Отправьте время или /cancel.",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast")]]),
    },
  );
});

bot.action("admin:broadcast:list", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await renderScheduledList(ctx);
});

bot.action(/^admin:broadcast:cancel:(\d+)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const id = parseInt(m[1], 10);
  try { await ctx.answerCbQuery("Отменяю..."); } catch { /* ignore */ }
  await cancelScheduledBroadcast(id);
  await renderScheduledList(ctx);
});

// ===== Recurring broadcasts =====

async function renderRecurringList(ctx: Context): Promise<void> {
  const items = await listRecurringBroadcasts();
  if (items.length === 0) {
    await ctx.editMessageText(
      "🔁 *Повторяющиеся рассылки*\n\n_Список пуст_\n\nДобавьте первую — например, ежедневное напоминание в 10:00 МСК.",
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("➕ Добавить", "admin:broadcast:recurring:add")],
          [Markup.button.callback("🔙 Назад", "admin:broadcast")],
        ]),
      },
    );
    return;
  }
  const lines = items.map((r) => {
    const preview = r.message.length > 40 ? r.message.slice(0, 40) + "…" : r.message;
    const cleanPreview = preview.replace(/[*_`\[\]]/g, " ");
    const status = r.active ? "✅" : "⏸";
    const next = r.active ? `\n  ⏭ Следующая: ${formatMoscow(r.nextFireAt)} МСК` : "";
    return `${status} *#${r.id}* — ${describeRecurring(r)}${next}\n  📨 Отправлено: ${r.totalSent}\n  _${cleanPreview}_`;
  });
  const buttons = items.slice(0, 8).map((r) => [
    Markup.button.callback(
      r.active ? `⏸ #${r.id}` : `▶️ #${r.id}`,
      `admin:broadcast:recurring:toggle:${r.id}`,
    ),
    Markup.button.callback(`🗑 #${r.id}`, `admin:broadcast:recurring:delete:${r.id}`),
  ]);
  buttons.push([Markup.button.callback("➕ Добавить", "admin:broadcast:recurring:add")]);
  buttons.push([Markup.button.callback("🔙 Назад", "admin:broadcast")]);
  await ctx.editMessageText(
    "🔁 *Повторяющиеся рассылки*\n\n" + lines.join("\n\n"),
    { parse_mode: "Markdown", ...Markup.inlineKeyboard(buttons) },
  );
}

bot.action("admin:broadcast:recurring", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "idle" });
  await renderRecurringList(ctx);
});

bot.action("admin:broadcast:recurring:add", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText(
    "🔁 *Новая повторяющаяся рассылка*\n\nКак часто отправлять?",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([
        [Markup.button.callback("📅 Ежедневно", "admin:broadcast:recurring:add:daily")],
        [Markup.button.callback("📆 Еженедельно", "admin:broadcast:recurring:add:weekly")],
        [Markup.button.callback("🔙 Назад", "admin:broadcast:recurring")],
      ]),
    },
  );
});

bot.action("admin:broadcast:recurring:add:daily", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "recurring_time", kind: "daily" });
  await ctx.editMessageText(
    "📅 *Ежедневная рассылка*\n\nВ какое время по МСК отправлять?\nФормат: `HH:MM` (например, `10:00` или `21:30`).\n\nИли /cancel.",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast:recurring")]]),
    },
  );
});

bot.action("admin:broadcast:recurring:add:weekly", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const buttons: ReturnType<typeof Markup.button.callback>[][] = [];
  for (let i = 0; i < DAY_PICKER_ORDER.length; i += 2) {
    const row = [DAY_PICKER_ORDER[i]];
    if (i + 1 < DAY_PICKER_ORDER.length) row.push(DAY_PICKER_ORDER[i + 1]);
    buttons.push(
      row.map((dow) =>
        Markup.button.callback(
          DAY_LABELS_FULL[dow],
          `admin:broadcast:recurring:add:weekly:${dow}`,
        ),
      ),
    );
  }
  buttons.push([Markup.button.callback("🔙 Назад", "admin:broadcast:recurring:add")]);
  await ctx.editMessageText(
    "📆 *Еженедельная рассылка*\n\nВ какой день недели отправлять?",
    { parse_mode: "Markdown", ...Markup.inlineKeyboard(buttons) },
  );
});

bot.action(/^admin:broadcast:recurring:add:weekly:(\d)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const dow = parseInt(m[1], 10);
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  setOwnerMode(ctx.from!.id, { mode: "recurring_time", kind: "weekly", dayOfWeek: dow });
  await ctx.editMessageText(
    `📆 *${DAY_LABELS_FULL[dow]}*\n\nВ какое время по МСК отправлять?\nФормат: \`HH:MM\` (например, \`10:00\` или \`21:30\`).\n\nИли /cancel.`,
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast:recurring")]]),
    },
  );
});

bot.action(/^admin:broadcast:recurring:toggle:(\d+)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const id = parseInt(m[1], 10);
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  const items = await listRecurringBroadcasts();
  const row = items.find((r) => r.id === id);
  if (!row) {
    await renderRecurringList(ctx);
    return;
  }
  const nowActive = !row.active;
  await setRecurringActive(id, nowActive);
  if (nowActive) {
    const nextFireAt = computeNextRecurringFire(
      row.kind as "daily" | "weekly",
      row.hour,
      row.minute,
      row.dayOfWeek,
    );
    await db
      .update(recurringBroadcastsTable)
      .set({ nextFireAt })
      .where(eq(recurringBroadcastsTable.id, id));
  }
  await renderRecurringList(ctx);
});

bot.action(/^admin:broadcast:recurring:delete:(\d+)$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const id = parseInt(m[1], 10);
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText(`🗑 Удалить повторяющуюся рассылку *#${id}*?`, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [
        Markup.button.callback("✅ Да", `admin:broadcast:recurring:delete:${id}:yes`),
        Markup.button.callback("❌ Нет", "admin:broadcast:recurring"),
      ],
    ]),
  });
});

bot.action(/^admin:broadcast:recurring:delete:(\d+):yes$/, async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  const m = (ctx as Context & { match: RegExpExecArray }).match;
  const id = parseInt(m[1], 10);
  try { await ctx.answerCbQuery("Удалено"); } catch { /* ignore */ }
  await deleteRecurringBroadcast(id);
  await renderRecurringList(ctx);
});

bot.action("admin:users", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText(
    "👥 *Пользователи*\n\n" +
      `Всего известных пользователей: *${knownUsers.size}*\n\n` +
      "Это все, кто хотя бы раз нажимал /start или /links — они получат рассылку.",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([
        [Markup.button.callback("📢 Сделать рассылку", "admin:broadcast")],
        [Markup.button.callback("🔙 Назад", "admin:main")],
      ]),
    },
  );
});

bot.action("admin:warnings", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  let total = 0;
  let userCount = 0;
  const lines: string[] = [];
  for (const [chatId, perChat] of warnings.entries()) {
    for (const [userId, count] of perChat.entries()) {
      total += count;
      if (count > 0) {
        userCount += 1;
        lines.push(`  • чат \`${chatId}\`, юзер \`${userId}\` — *${count}/3*`);
      }
    }
  }
  const list = lines.length ? lines.slice(0, 20).join("\n") : "  _нет активных_";
  await ctx.editMessageText(
    "⚠️ *Активные предупреждения*\n\n" +
      `📋 Сумма очков: *${total}*\n` +
      `👤 Пользователей: *${userCount}*\n\n` +
      "*Список:*\n" + list +
      "\n\n_Чтобы выдать предупреждение — ответьте на сообщение пользователя в группе командой /warn._",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:main")]]),
    },
  );
});

bot.action("admin:help", async (ctx) => {
  if (!(await ownerGate(ctx))) return;
  try { await ctx.answerCbQuery(); } catch { /* ignore */ }
  await ctx.editMessageText(
    "ℹ️ *Команды владельца*\n\n" +
      "🔗 *Общие:*\n" +
      "/start — Приветствие и список\n" +
      "/links — Список предложений\n" +
      "/help — Помощь\n" +
      "/myid — Ваш Telegram ID\n" +
      "/admin или /menu — Это меню\n" +
      "/cancel — Отменить ввод\n\n" +
      "👮 *Модерация (ответом на сообщение):*\n" +
      "/ban — Забанить\n" +
      "/kick — Кикнуть\n" +
      "/mute — Замутить\n" +
      "/unmute — Размутить\n" +
      "/warn — Предупредить (3 → авто-бан)\n" +
      "/warns — Узнать количество предупреждений\n\n" +
      "🔒 *Управление ссылками:*\n" +
      "/addlink `Название | https://...`\n" +
      "/removelink `<номер>`\n" +
      "/stats — Статистика",
    {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "admin:main")]]),
    },
  );
});

// Owner text input handler — must be the LAST text handler so commands win first
bot.on(message("text"), async (ctx, next) => {
  if (!isOwner(ctx)) return next();
  const state = getOwnerMode(ctx.from!.id);
  if (state.mode === "idle") return next();
  const text = ctx.message.text;
  if (text.startsWith("/")) return next();

  if (state.mode === "addlink") {
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const parts = text.split("|");
    if (parts.length < 2) {
      await ctx.reply(
        "⚠️ Неверный формат. Используйте: `Название | https://example.com`",
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("🔙 В меню", "admin:main")]]),
        },
      );
      return;
    }
    const title = parts[0].trim();
    const url = parts.slice(1).join("|").trim();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      await ctx.reply("⚠️ URL должен начинаться с http:// или https://");
      return;
    }
    const added = await adminAddLink(title, url);
    await ctx.reply(
      `✅ Добавлено: *${added.title}* (#${added.index + 1})`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([[Markup.button.callback("🔙 В меню", "admin:main")]]),
      },
    );
    return;
  }

  if (state.mode === "broadcast") {
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    await ctx.reply(`📢 Начинаю рассылку для ${knownUsers.size} пользователей...`);
    const result = await adminBroadcast(text);
    await ctx.reply(
      "✅ Рассылка завершена.\n\n" +
        `📤 Отправлено попыток: *${result.attempted}*\n` +
        `✅ Доставлено: *${result.delivered}*\n` +
        `❌ Не доставлено: *${result.failed}*`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([[Markup.button.callback("🔙 В меню", "admin:main")]]),
      },
    );
    return;
  }

  if (state.mode === "schedule_time") {
    const parsed = parseScheduleTime(text);
    if (!parsed) {
      await ctx.reply(
        "⚠️ Не удалось распознать время. Примеры: `30`, `2ч`, `1д`, `15:30`, `25.04.2026 15:30`",
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast")]]),
        },
      );
      return;
    }
    setOwnerMode(ctx.from!.id, { mode: "schedule_message", scheduledAt: parsed });
    await ctx.reply(
      `🕒 Время: *${formatMoscow(parsed)}* (МСК)\n\nТеперь отправьте текст сообщения для рассылки (Markdown поддерживается). Или /cancel.`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast")]]),
      },
    );
    return;
  }

  if (state.mode === "schedule_message") {
    const when = state.scheduledAt;
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const id = await scheduleBroadcast(text, when);
    await ctx.reply(
      `✅ Рассылка #${id} запланирована на *${formatMoscow(when)}* (МСК).\n\nПолучателей на момент отправки: будет рассчитано в момент запуска.`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("📋 Список", "admin:broadcast:list")],
          [Markup.button.callback("🔙 В меню", "admin:main")],
        ]),
      },
    );
    return;
  }

  if (state.mode === "recurring_time") {
    const parsed = parseHHMM(text);
    if (!parsed) {
      await ctx.reply(
        "⚠️ Не понял формат. Отправьте время как `HH:MM`, например `10:00` или `21:30`. Или /cancel.",
        { parse_mode: "Markdown" },
      );
      return;
    }
    const dayLabel =
      state.kind === "weekly"
        ? `${DAY_LABELS_FULL[state.dayOfWeek ?? 0]}, `
        : "Ежедневно, ";
    const pad = (n: number) => String(n).padStart(2, "0");
    setOwnerMode(ctx.from!.id, {
      mode: "recurring_message",
      kind: state.kind,
      hour: parsed.hour,
      minute: parsed.minute,
      dayOfWeek: state.dayOfWeek,
    });
    await ctx.reply(
      `🕒 ${dayLabel}${pad(parsed.hour)}:${pad(parsed.minute)} МСК.\n\nТеперь отправьте текст сообщения для рассылки (Markdown поддерживается). Или /cancel.`,
      {
        ...Markup.inlineKeyboard([[Markup.button.callback("❌ Отмена", "admin:broadcast:recurring")]]),
      },
    );
    return;
  }

  if (state.mode === "recurring_message") {
    const trimmed = text.trim();
    if (!trimmed) {
      await ctx.reply("⚠️ Сообщение не может быть пустым.");
      return;
    }
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const id = await createRecurringBroadcast({
      message: trimmed,
      kind: state.kind,
      hour: state.hour,
      minute: state.minute,
      dayOfWeek: state.dayOfWeek,
    });
    const desc = describeRecurring({
      kind: state.kind,
      hour: state.hour,
      minute: state.minute,
      dayOfWeek: state.dayOfWeek ?? null,
    });
    const nextFireAt = computeNextRecurringFire(
      state.kind,
      state.hour,
      state.minute,
      state.dayOfWeek ?? null,
    );
    await ctx.reply(
      `✅ Повторяющаяся рассылка #${id} создана.\n\n${desc}\n⏭ Первая отправка: *${formatMoscow(nextFireAt)}* МСК`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([
          [Markup.button.callback("📋 Список", "admin:broadcast:recurring")],
          [Markup.button.callback("🔙 В меню", "admin:main")],
        ]),
      },
    );
    return;
  }

  if (state.mode === "rename_link") {
    const idx = state.index;
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const newTitle = text.trim();
    if (!newTitle || newTitle.length > 64) {
      await ctx.reply("⚠️ Название должно быть от 1 до 64 символов.", {
        ...Markup.inlineKeyboard([[Markup.button.callback("🔙 К ссылкам", "admin:links")]]),
      });
      return;
    }
    const updated = await adminUpdateLink(idx, { title: newTitle });
    if (!updated) {
      await ctx.reply("❌ Ссылка не найдена.");
      return;
    }
    await ctx.reply(`✅ Ссылка #${idx + 1} переименована в *${updated.title}*.`, {
      parse_mode: "Markdown",
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 К ссылкам", "admin:links")]]),
    });
    return;
  }

  if (state.mode === "edit_welcome") {
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const newText = text.trim();
    if (!newText || newText.length > 1024) {
      await ctx.reply("⚠️ Приветствие должно быть от 1 до 1024 символов.");
      return;
    }
    settings.welcomeCaption = newText;
    await persistSetting("welcomeCaption", newText);
    await ctx.reply("✅ Приветствие обновлено. Вот как оно теперь выглядит:", {
      ...Markup.inlineKeyboard([[Markup.button.callback("🔙 К настройкам", "admin:settings")]]),
    });
    try {
      await ctx.replyWithPhoto(Input.fromLocalFile(WELCOME_IMAGE), {
        caption: settings.welcomeCaption,
        parse_mode: "Markdown",
        ...buildStartKeyboard(),
      });
    } catch (err) {
      logger.warn({ err }, "Failed to send welcome preview");
    }
    return;
  }

  if (state.mode === "edit_description") {
    setOwnerMode(ctx.from!.id, { mode: "idle" });
    const newText = text.trim();
    if (!newText || newText.length > 512) {
      await ctx.reply("⚠️ Описание должно быть от 1 до 512 символов.");
      return;
    }
    settings.botDescription = newText;
    await persistSetting("botDescription", newText);
    try {
      await bot.telegram.setMyDescription(newText);
      await ctx.reply(
        "✅ Описание бота обновлено.\n\n_Telegram может кешировать это значение несколько минут — изменение в чате с ботом появится не сразу._",
        {
          parse_mode: "Markdown",
          ...Markup.inlineKeyboard([[Markup.button.callback("🔙 К настройкам", "admin:settings")]]),
        },
      );
    } catch (err) {
      logger.error({ err }, "Failed to apply bot description");
      await ctx.reply("⚠️ Не удалось применить описание в Telegram. Сохранил локально, попробую позже.");
    }
    return;
  }

  return next();
});

bot.catch((err, ctx) => {
  logger.error({ err, updateType: ctx.updateType }, "Bot error");
});

async function configureBotProfile(): Promise<void> {
  try {
    await bot.telegram.setMyDescription(settings.botDescription);
    await bot.telegram.setMyShortDescription(
      "Онлайн займы, Деньги Срочно, Микрозаймы, Займы онлайн, Деньги быстро, Деньги на карту, Взаймы онлайн",
    );
    logger.info("Bot description updated");
  } catch (err) {
    logger.error({ err }, "Failed to update bot description");
  }
}

// ===== Scheduled broadcasts =====

const MOSCOW_OFFSET_MIN = 3 * 60;

function nowInMoscow(): Date {
  const utcMs = Date.now();
  return new Date(utcMs + MOSCOW_OFFSET_MIN * 60_000);
}

function moscowDateToUtc(year: number, month: number, day: number, hour: number, minute: number): Date {
  // Construct the Moscow wall-clock as if it were UTC, then shift back by the offset
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  return new Date(asUtc - MOSCOW_OFFSET_MIN * 60_000);
}

export function formatMoscow(date: Date): string {
  const m = new Date(date.getTime() + MOSCOW_OFFSET_MIN * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(m.getUTCDate())}.${pad(m.getUTCMonth() + 1)}.${m.getUTCFullYear()} ${pad(m.getUTCHours())}:${pad(m.getUTCMinutes())}`;
}

export function parseScheduleTime(input: string): Date | null {
  const trimmed = input.trim();

  // Plain number → minutes from now
  if (/^\d+$/.test(trimmed)) {
    const minutes = parseInt(trimmed, 10);
    if (minutes > 0 && minutes < 60 * 24 * 365) {
      return new Date(Date.now() + minutes * 60_000);
    }
  }

  // Nh / Nч → hours from now
  let m = trimmed.match(/^(\d+)\s*(?:ч|h)$/i);
  if (m) {
    const hours = parseInt(m[1], 10);
    if (hours > 0 && hours < 24 * 365) return new Date(Date.now() + hours * 3_600_000);
  }

  // Nd / Nд → days from now
  m = trimmed.match(/^(\d+)\s*(?:д|d)$/i);
  if (m) {
    const days = parseInt(m[1], 10);
    if (days > 0 && days < 365) return new Date(Date.now() + days * 86_400_000);
  }

  // HH:MM → today (or tomorrow if already passed) in Moscow time
  m = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const hour = parseInt(m[1], 10);
    const minute = parseInt(m[2], 10);
    if (hour < 24 && minute < 60) {
      const now = nowInMoscow();
      let target = moscowDateToUtc(
        now.getUTCFullYear(),
        now.getUTCMonth() + 1,
        now.getUTCDate(),
        hour,
        minute,
      );
      if (target.getTime() <= Date.now() + 30_000) {
        target = new Date(target.getTime() + 86_400_000);
      }
      return target;
    }
  }

  // DD.MM.YYYY HH:MM → absolute Moscow time
  m = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    const hour = parseInt(m[4], 10);
    const minute = parseInt(m[5], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour < 24 && minute < 60) {
      const target = moscowDateToUtc(year, month, day, hour, minute);
      if (target.getTime() > Date.now()) return target;
    }
  }

  return null;
}

const DAY_LABELS_FULL = [
  "Воскресенье",
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
];
const DAY_PICKER_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function parseHHMM(input: string): { hour: number; minute: number } | null {
  const m = input.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function computeNextRecurringFire(
  kind: "daily" | "weekly",
  hour: number,
  minute: number,
  dayOfWeek: number | null,
  from: Date = new Date(),
): Date {
  const nowMsk = new Date(from.getTime() + MOSCOW_OFFSET_MIN * 60_000);
  let target = moscowDateToUtc(
    nowMsk.getUTCFullYear(),
    nowMsk.getUTCMonth() + 1,
    nowMsk.getUTCDate(),
    hour,
    minute,
  );
  if (kind === "daily") {
    if (target.getTime() <= from.getTime() + 30_000) {
      target = new Date(target.getTime() + 86_400_000);
    }
    return target;
  }
  // weekly
  const targetDow = dayOfWeek ?? 0;
  const targetMsk = new Date(target.getTime() + MOSCOW_OFFSET_MIN * 60_000);
  const todayDow = targetMsk.getUTCDay();
  let diffDays = (targetDow - todayDow + 7) % 7;
  if (diffDays === 0 && target.getTime() <= from.getTime() + 30_000) {
    diffDays = 7;
  }
  return new Date(target.getTime() + diffDays * 86_400_000);
}

export function describeRecurring(row: {
  kind: string;
  hour: number;
  minute: number;
  dayOfWeek: number | null;
}): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(row.hour)}:${pad(row.minute)}`;
  if (row.kind === "weekly") {
    const dow = row.dayOfWeek ?? 0;
    return `Каждый ${DAY_LABELS_FULL[dow]} в ${time} МСК`;
  }
  return `Ежедневно в ${time} МСК`;
}

export async function listRecurringBroadcasts() {
  return db
    .select()
    .from(recurringBroadcastsTable)
    .orderBy(asc(recurringBroadcastsTable.id));
}

export async function createRecurringBroadcast(params: {
  message: string;
  kind: "daily" | "weekly";
  hour: number;
  minute: number;
  dayOfWeek?: number;
}): Promise<number> {
  const nextFireAt = computeNextRecurringFire(
    params.kind,
    params.hour,
    params.minute,
    params.dayOfWeek ?? null,
  );
  const [row] = await db
    .insert(recurringBroadcastsTable)
    .values({
      message: params.message,
      kind: params.kind,
      hour: params.hour,
      minute: params.minute,
      dayOfWeek: params.dayOfWeek ?? null,
      active: true,
      nextFireAt,
    })
    .returning({ id: recurringBroadcastsTable.id });
  logger.info({ id: row.id, kind: params.kind, nextFireAt }, "Recurring broadcast created");
  return row.id;
}

export async function setRecurringActive(id: number, active: boolean): Promise<boolean> {
  const result = await db
    .update(recurringBroadcastsTable)
    .set({ active })
    .where(eq(recurringBroadcastsTable.id, id))
    .returning({ id: recurringBroadcastsTable.id });
  return result.length > 0;
}

export async function deleteRecurringBroadcast(id: number): Promise<boolean> {
  const result = await db
    .delete(recurringBroadcastsTable)
    .where(eq(recurringBroadcastsTable.id, id))
    .returning({ id: recurringBroadcastsTable.id });
  return result.length > 0;
}

export async function scheduleBroadcast(message: string, scheduledAt: Date): Promise<number> {
  const [row] = await db
    .insert(scheduledBroadcastsTable)
    .values({ message, scheduledAt, status: "pending" })
    .returning({ id: scheduledBroadcastsTable.id });
  logger.info({ id: row.id, scheduledAt }, "Scheduled broadcast created");
  return row.id;
}

export async function listPendingBroadcasts() {
  return db
    .select()
    .from(scheduledBroadcastsTable)
    .where(eq(scheduledBroadcastsTable.status, "pending"))
    .orderBy(asc(scheduledBroadcastsTable.scheduledAt));
}

export async function listRecentBroadcasts(limit = 10) {
  return db
    .select()
    .from(scheduledBroadcastsTable)
    .orderBy(asc(scheduledBroadcastsTable.scheduledAt))
    .limit(limit);
}

export async function cancelScheduledBroadcast(id: number): Promise<boolean> {
  const result = await db
    .update(scheduledBroadcastsTable)
    .set({ status: "cancelled" })
    .where(and(eq(scheduledBroadcastsTable.id, id), eq(scheduledBroadcastsTable.status, "pending")))
    .returning({ id: scheduledBroadcastsTable.id });
  return result.length > 0;
}

async function renderScheduledList(ctx: Context): Promise<void> {
  const pending = await listPendingBroadcasts();
  if (pending.length === 0) {
    await ctx.editMessageText("📭 Нет запланированных рассылок.", {
      ...Markup.inlineKeyboard([
        [Markup.button.callback("📅 Запланировать", "admin:broadcast:schedule")],
        [Markup.button.callback("🔙 Назад", "admin:broadcast")],
      ]),
    });
    return;
  }
  const lines = pending.map((b) => {
    const preview = b.message.length > 40 ? b.message.slice(0, 40) + "…" : b.message;
    return `• #${b.id} — *${formatMoscow(b.scheduledAt)}* МСК\n  _${preview.replace(/[*_`\[\]]/g, " ")}_`;
  });
  const buttons = pending.slice(0, 10).map((b) => [
    Markup.button.callback(`❌ Отменить #${b.id}`, `admin:broadcast:cancel:${b.id}`),
  ]);
  buttons.push([Markup.button.callback("🔙 Назад", "admin:broadcast")]);
  await ctx.editMessageText(
    "📋 *Запланированные рассылки*\n\n" + lines.join("\n\n"),
    { parse_mode: "Markdown", ...Markup.inlineKeyboard(buttons) },
  );
}

let schedulerRunning = false;

async function runDueBroadcasts(): Promise<void> {
  if (schedulerRunning) return;
  schedulerRunning = true;
  try {
    const due = await db
      .select()
      .from(scheduledBroadcastsTable)
      .where(
        and(
          eq(scheduledBroadcastsTable.status, "pending"),
          lte(scheduledBroadcastsTable.scheduledAt, new Date()),
        ),
      );
    for (const job of due) {
      // Claim the job atomically so concurrent runs don't double-send
      const claimed = await db
        .update(scheduledBroadcastsTable)
        .set({ status: "sending" })
        .where(
          and(
            eq(scheduledBroadcastsTable.id, job.id),
            eq(scheduledBroadcastsTable.status, "pending"),
          ),
        )
        .returning({ id: scheduledBroadcastsTable.id });
      if (claimed.length === 0) continue;
      logger.info({ id: job.id }, "Running scheduled broadcast");
      try {
        const result = await adminBroadcast(job.message);
        await db
          .update(scheduledBroadcastsTable)
          .set({
            status: "sent",
            delivered: result.delivered,
            failed: result.failed,
            sentAt: new Date(),
          })
          .where(eq(scheduledBroadcastsTable.id, job.id));
        try {
          await bot.telegram.sendMessage(
            OWNER_ID,
            `📬 Запланированная рассылка #${job.id} выполнена.\n\n✅ Доставлено: *${result.delivered}*\n❌ Не доставлено: *${result.failed}*`,
            { parse_mode: "Markdown" },
          );
        } catch (notifyErr) {
          logger.warn({ err: notifyErr }, "Failed to notify owner about scheduled broadcast");
        }
      } catch (err) {
        logger.error({ err, id: job.id }, "Scheduled broadcast failed");
        await db
          .update(scheduledBroadcastsTable)
          .set({ status: "failed", sentAt: new Date() })
          .where(eq(scheduledBroadcastsTable.id, job.id));
      }
    }

    // Recurring broadcasts
    const dueRecurring = await db
      .select()
      .from(recurringBroadcastsTable)
      .where(
        and(
          eq(recurringBroadcastsTable.active, true),
          lte(recurringBroadcastsTable.nextFireAt, new Date()),
        ),
      );
    for (const job of dueRecurring) {
      // Atomically advance nextFireAt to claim — if another worker beat us, the WHERE won't match
      const newNext = computeNextRecurringFire(
        job.kind as "daily" | "weekly",
        job.hour,
        job.minute,
        job.dayOfWeek,
        new Date(job.nextFireAt.getTime() + 60_000),
      );
      const claimed = await db
        .update(recurringBroadcastsTable)
        .set({ nextFireAt: newNext })
        .where(
          and(
            eq(recurringBroadcastsTable.id, job.id),
            eq(recurringBroadcastsTable.nextFireAt, job.nextFireAt),
          ),
        )
        .returning({ id: recurringBroadcastsTable.id });
      if (claimed.length === 0) continue;
      logger.info({ id: job.id, kind: job.kind }, "Running recurring broadcast");
      try {
        const result = await adminBroadcast(job.message);
        await db
          .update(recurringBroadcastsTable)
          .set({
            lastFiredAt: new Date(),
            totalSent: sql`${recurringBroadcastsTable.totalSent} + ${result.delivered}`,
          })
          .where(eq(recurringBroadcastsTable.id, job.id));
        try {
          await bot.telegram.sendMessage(
            OWNER_ID,
            `🔁 Повторяющаяся рассылка #${job.id} выполнена.\n\n${describeRecurring(job)}\n✅ Доставлено: *${result.delivered}*\n❌ Не доставлено: *${result.failed}*\n⏭ Следующая: *${formatMoscow(newNext)}* МСК`,
            { parse_mode: "Markdown" },
          );
        } catch (notifyErr) {
          logger.warn({ err: notifyErr }, "Failed to notify owner about recurring broadcast");
        }
      } catch (err) {
        logger.error({ err, id: job.id }, "Recurring broadcast failed");
      }
    }
  } catch (err) {
    logger.error({ err }, "Scheduler tick failed");
  } finally {
    schedulerRunning = false;
  }
}

function startScheduler(): void {
  setInterval(() => {
    void runDueBroadcasts();
    void runDueAutoBackup();
  }, 30_000);
  // Also run once shortly after startup to flush anything overdue
  setTimeout(() => {
    void runDueBroadcasts();
    void runDueAutoBackup();
  }, 5_000);
  logger.info("Broadcast scheduler started (poll: 30s)");
}

export async function startBot(): Promise<void> {
  await loadStateFromDb();

  bot.launch({ dropPendingUpdates: true });
  logger.info("Telegram bot started (long polling)");

  configureBotProfile();
  startScheduler();

  process.once("SIGINT", () => bot.stop("SIGINT"));
  process.once("SIGTERM", () => bot.stop("SIGTERM"));
}

// ===== Admin API helpers =====

export interface AdminLink {
  index: number;
  title: string;
  url: string;
  clicks: number;
}

export function listLinks(): AdminLink[] {
  return linkList.map((e, i) => ({
    index: i,
    title: e.title,
    url: e.url,
    clicks: e.clicks ?? 0,
  }));
}

export async function adminAddLink(title: string, url: string): Promise<AdminLink> {
  const entry: LinkEntry = { title, url, clicks: 0 };
  linkList.push(entry);
  await rewriteAllLinks();
  return {
    index: linkList.length - 1,
    title: entry.title,
    url: entry.url,
    clicks: 0,
  };
}

export async function adminUpdateLink(
  index: number,
  patch: { title?: string; url?: string },
): Promise<AdminLink | null> {
  const entry = linkList[index];
  if (!entry) return null;
  if (patch.title !== undefined) entry.title = patch.title;
  if (patch.url !== undefined) entry.url = patch.url;
  await rewriteAllLinks();
  return {
    index,
    title: entry.title,
    url: entry.url,
    clicks: entry.clicks ?? 0,
  };
}

export async function adminRemoveLink(index: number): Promise<AdminLink | null> {
  const entry = linkList[index];
  if (!entry) return null;
  linkList.splice(index, 1);
  await rewriteAllLinks();
  return {
    index,
    title: entry.title,
    url: entry.url,
    clicks: entry.clicks ?? 0,
  };
}

export async function adminResetClicks(index?: number): Promise<void> {
  if (index === undefined) {
    for (const e of linkList) e.clicks = 0;
    try {
      await db.update(linksTable).set({ clicks: 0 });
    } catch (err) {
      logger.error({ err }, "Failed to reset all clicks");
    }
  } else {
    const entry = linkList[index];
    if (entry) {
      entry.clicks = 0;
      try {
        await db.update(linksTable).set({ clicks: 0 }).where(eq(linksTable.position, index));
      } catch (err) {
        logger.error({ err, index }, "Failed to reset link clicks");
      }
    }
  }
}

export interface AdminStats {
  uniqueUsers: number;
  totalStarts: number;
  totalLinkOpens: number;
  totalLinks: number;
  totalClicks: number;
  totalWarnings: number;
  totalBans: number;
  totalKicks: number;
  totalMutes: number;
  activeWarningPoints: number;
  usersWithWarnings: number;
  topOffers: { index: number; title: string; clicks: number }[];
}

export function adminGetStats(): AdminStats {
  let activeWarnings = 0;
  let usersWithWarnings = 0;
  for (const perChat of warnings.values()) {
    for (const count of perChat.values()) {
      activeWarnings += count;
      if (count > 0) usersWithWarnings += 1;
    }
  }
  const totalClicks = linkList.reduce((sum, e) => sum + (e.clicks ?? 0), 0);
  const topOffers = linkList
    .map((e, i) => ({ index: i, title: e.title, clicks: e.clicks ?? 0 }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 10);
  return {
    uniqueUsers: knownUsers.size,
    totalStarts: stats.totalStarts,
    totalLinkOpens: stats.totalLinkOpens,
    totalLinks: linkList.length,
    totalClicks,
    totalWarnings: stats.totalWarnings,
    totalBans: stats.totalBans,
    totalKicks: stats.totalKicks,
    totalMutes: stats.totalMutes,
    activeWarningPoints: activeWarnings,
    usersWithWarnings,
    topOffers,
  };
}

export interface BroadcastResult {
  attempted: number;
  delivered: number;
  failed: number;
}

export async function adminBroadcast(text: string): Promise<BroadcastResult> {
  const recipients = Array.from(knownUsers);
  let delivered = 0;
  let failed = 0;
  for (const userId of recipients) {
    try {
      await bot.telegram.sendMessage(userId, text, { parse_mode: "Markdown" });
      delivered += 1;
    } catch (err) {
      failed += 1;
      logger.warn({ err, userId }, "Broadcast delivery failed");
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  return { attempted: recipients.length, delivered, failed };
}
