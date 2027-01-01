import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

// A household is an atomic aggregate. Compare-and-swap revisions serialize
// completions, approvals and reward spending across devices without lost writes.
export const households = sqliteTable("households", {
  id: text("id").primaryKey(),
  revision: integer("revision").notNull().default(0),
  data: text("data").notNull(),
});
export const attempts = sqliteTable("attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  expires: integer("expires").notNull(),
});
export const oauthFlows = sqliteTable("oauth_flows", {
  id: text("id").primaryKey(),
  data: text("data").notNull(),
  expires: integer("expires").notNull(),
});
// Home Studio layout versions live outside the household row so a long version list never
// slows down or bloats every chore and reward update.
export const studioVersions = sqliteTable("studio_versions", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull(),
  savedAt: integer("saved_at").notNull(),
  data: text("data").notNull(),
}, table => [index("studio_versions_household_saved").on(table.householdId, table.savedAt)]);
