import { pgTable, text, integer, bigint, primaryKey, serial, timestamp, boolean } from "drizzle-orm/pg-core";

export const linksTable = pgTable("links", {
  id: serial("id").primaryKey(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  clicks: integer("clicks").notNull().default(0),
});

export const statsTable = pgTable("stats", {
  id: integer("id").primaryKey().default(1),
  totalStarts: integer("total_starts").notNull().default(0),
  totalLinkOpens: integer("total_link_opens").notNull().default(0),
  totalWarnings: integer("total_warnings").notNull().default(0),
  totalBans: integer("total_bans").notNull().default(0),
  totalKicks: integer("total_kicks").notNull().default(0),
  totalMutes: integer("total_mutes").notNull().default(0),
});

export const knownUsersTable = pgTable("known_users", {
  telegramId: bigint("telegram_id", { mode: "number" }).primaryKey(),
});

export const warningsTable = pgTable(
  "warnings",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.userId] })],
);

export const scheduledBroadcastsTable = pgTable("scheduled_broadcasts", {
  id: serial("id").primaryKey(),
  message: text("message").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("pending"),
  delivered: integer("delivered").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});

export const settingsTable = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const recurringBroadcastsTable = pgTable("recurring_broadcasts", {
  id: serial("id").primaryKey(),
  message: text("message").notNull(),
  kind: text("kind").notNull(),
  hour: integer("hour").notNull(),
  minute: integer("minute").notNull(),
  dayOfWeek: integer("day_of_week"),
  active: boolean("active").notNull().default(true),
  nextFireAt: timestamp("next_fire_at", { withTimezone: true }).notNull(),
  lastFiredAt: timestamp("last_fired_at", { withTimezone: true }),
  totalSent: integer("total_sent").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type LinkRow = typeof linksTable.$inferSelect;
export type StatsRow = typeof statsTable.$inferSelect;
export type ScheduledBroadcastRow = typeof scheduledBroadcastsTable.$inferSelect;
export type SettingRow = typeof settingsTable.$inferSelect;
